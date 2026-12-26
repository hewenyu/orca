#include "agents/agent_session_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <algorithm>
#include <filesystem>

namespace sunshine::agents {
namespace {

std::string chat_pane_key(const std::string& sid) {
  auto hex = crypto::sha256_hex(sid);
  hex[12] = '4';
  hex[16] = 'a';
  return "structured-agent-session-" + sid + ":" + hex.substr(0, 8) + "-" + hex.substr(8, 4) +
         "-" + hex.substr(12, 4) + "-" + hex.substr(16, 4) + "-" + hex.substr(20, 12);
}

std::string text_blocks(const json& body) {
  std::string text;
  if (!body.contains("blocks") || !body["blocks"].is_array()) return text;
  for (const auto& block : body.at("blocks")) {
    if (string_field(block, "type") != "text") continue;
    if (!text.empty()) text += "\n";
    text += string_field(block, "text");
  }
  return text;
}

json read_entry(const json& body) {
  auto kind = string_field(body, "kind");
  if (kind == "message") {
    return {{"kind", kind}, {"role", string_field(body, "role")}, {"text", text_blocks(body)}};
  }
  if (kind == "question" || kind == "approval") {
    auto text = string_field(body, "title", string_field(body, "question"));
    if (body.contains("questions") && body["questions"].is_array()) {
      for (const auto& question : body["questions"]) {
        if (!text.empty()) text += "\n";
        text += string_field(question, "question");
      }
    }
    auto resolution = body.value("resolution", json::object());
    return {{"kind", kind}, {"text", text}, {"pending", string_field(resolution, "state") == "pending"}};
  }
  if (kind == "tool" || kind == "tool-call") {
    return {{"kind", "tool"}, {"name", string_field(body, "name", string_field(body, "toolName"))},
            {"state", string_field(body, "state")}};
  }
  if (kind == "status" && string_field(body, "tone") == "error") {
    return {{"kind", "error"}, {"text", string_field(body, "text")}};
  }
  return nullptr;
}

}  // namespace

void AgentSessionService::record_activity(const std::string& sid) {
  auto m = journal_.get_session(sid);
  if (!m) return;
  std::string state = active(*m) ? "working" : "done";
  if (m->state == "waiting_input") {
    const auto requests = journal_.current_requests(sid).value("requests", json::array());
    bool blocked = std::any_of(requests.begin(), requests.end(), [](const auto& item) {
      return item.at("body").at("kind") == "approval";
    });
    state = blocked ? "blocked" : "waiting";
  }
  json row{{"sessionId", sid}, {"paneKey", chat_pane_key(sid)}, {"tabId", m->tab_id},
           {"worktreeId", m->worktree_id}, {"agentType", m->provider}, {"title", m->title},
           {"structuredHost", "owned"}, {"state", state}, {"mainAgent", {{"state", state}}}};
  if (!m->model.empty()) row["model"] = m->model;
  const char* key = m->provider == "claude" ? "claudeSessionId" : m->provider == "codex" ? "threadId" : "sessionId";
  auto provider_id = string_field(m->resume_cursor, key);
  if (!provider_id.empty()) {
    row["providerSession"] = {{"key", m->provider == "antigravity" ? "conversation_id" : "session_id"},
                              {"id", provider_id}, {"cwd", m->cwd}};
  }
  auto latest = journal_.latest_turn(sid);
  if (latest.is_object()) {
    const auto& turn = latest.at("turn");
    row["turnStartedAt"] = turn.value("startedAt", m->updated_at);
    if (state == "done" && turn.contains("outcome")) row["mainAgent"]["outcome"] = turn["outcome"];
    if (turn.contains("completedAt")) row["turnCompletedAt"] = turn["completedAt"];
    const auto user = journal_.get_item(sid, string_field(turn, "userItemId"));
    if (user.contains("body")) {
      auto prompt = text_blocks(user["body"]);
      if (!prompt.empty() && prompt.size() <= 2048) row["prompt"] = std::move(prompt);
    }
  }
  if (m->state == "error") row["mainAgent"]["outcome"] = "failure";
  hooks_.publish_activity("chat:" + sid, std::move(row));
}

json AgentSessionService::conversation_row(const SessionMeta& m) {
  auto row = session_info(m);
  row["paneKey"] = m.tab_id;
  row["workspace"] = m.cwd;
  row["state"] = m.state == "waiting_input" ? "waiting" : active(m) ? "working" : "done";
  if (!m.worktree_id.empty()) {
    if (auto workspace = catalog_.find_worktree(m.worktree_id)) {
      auto title = string_field(*workspace, "displayName");
      if (title.empty()) title = string_field(*workspace, "branch", m.cwd);
      row["workspace"] = title;
    }
  }
  row["lastAssistantMessage"] = journal_.last_reply(m.session_id);
  return row;
}

json AgentSessionService::list_agents() {
  json rows = json::array();
  for (const auto& s : journal_.list_sessions()) rows.push_back(conversation_row(s));
  return {{"agents", std::move(rows)}, {"truncated", false}};
}

json AgentSessionService::read_conversation(const SessionMeta& m, int limit) {
  if (limit < 1 || limit > 100) return failure("invalid_argument", "limit must be between 1 and 100");
  json params{{"sessionId", m.session_id}, {"limit", std::min(limit * 2 + 1, 200)}};
  json entries = json::array();
  bool more = false;
  std::string state;
  for (;;) {
    auto page = journal_.history(params);
    if (!page.value("ok", false)) return failure("not_found", "Chat changed while reading history");
    const auto& history = page.at("page");
    const auto& items = history.at("items");
    more = history.at("hasOlder");
    for (auto it = items.rbegin(); it != items.rend(); ++it) {
      const auto& body = it->at("body");
      if (body.contains("contextClear")) {
        more = false;
        break;
      }
      if (state.empty() && string_field(body, "kind") == "turn") {
        state = string_field(body, "state") == "running" ? "working" : "done";
      }
      auto entry = read_entry(body);
      if (entry.is_null()) continue;
      if (entries.size() == static_cast<size_t>(limit)) {
        more = true;
        break;
      }
      entries.push_back(std::move(entry));
    }
    if (!more || items.empty() || entries.size() == static_cast<size_t>(limit)) break;
    params["direction"] = "before";
    params["cursor"] = {{"epoch", history.at("epoch")}, {"sequence", items.front().at("sequence")}};
  }
  std::reverse(entries.begin(), entries.end());
  json result{{"orcaSessionId", m.session_id}, {"kind", "chat"}, {"agent", m.provider}, {"source", "chat"},
              {"entries", std::move(entries)}, {"limited", more}};
  if (!state.empty()) result["state"] = state;
  return result;
}

void AgentSessionService::add_receipt(json& result, const json& params,
                                      const std::string& fingerprint, bool create) {
  auto op = string_field(params, "clientOperationId");
  auto sid = string_field(result, "sessionId");
  if (create) {
    result["operationId"] = op;
    result["launchId"] = op;
    result["worktreeId"] = result.at("session").at("worktreeId");
    result["outcome"] = {{"kind", "structured"}, {"sessionId", sid}, {"tabId", result.at("tabId")},
                         {"handle", "structured-agent-session-" + sid}};
    result["receipt"] = {{"mode", "structured"}, {"preferred", "structured"},
                         {"reason", params.contains("surface") ? "requested" : "user_default"},
                         {"detail", "Opened the agent in a chat tab."}};
    if (result.contains("requestId")) {
      result["prompt"] = {{"delivery", "submit"}, {"outcome", "journaled"}, {"messageId", result.at("requestId")}};
    }
    return;
  }
  auto m = journal_.get_session(sid);
  if (!m) return;
  auto queued = result["value"].contains("queued");
  auto& value = result.at("value");
  auto fp = queued ? JournalEngine::compute_envelope_fingerprint(
                         "agentSession.send", {{"envelope", {{"sessionId", sid}}}, {"body", value["queued"].at("body")}})
                   : value["submission"].at("payloadFingerprint").get<std::string>();
  json chat{{"sessionId", sid}, {"operationId", op}, {"fingerprint", fp}, {"commandFingerprint", fingerprint},
            {"epoch", std::to_string(m->epoch)}, {"fence", journal_.fence(m->epoch)}};
  result["status"] = "accepted";
  result["receipt"] = {{"v", 1}, {"kind", "chat"}, {"orcaSessionId", sid}, {"requestId", op},
                       {"delivery", queued ? "admitted_queued" : "admitted_submitted"}, {"chat", chat}};
}

json AgentSessionService::terminal_fork(const json& p) {
  if (!p.value("fork", false) || string_field(p, "executionHostId") != "local") {
    return failure("unsupported", "Choose a local terminal copy");
  }
  const auto& source = p.at("sourceChat");
  auto sid = string_field(source, "sessionId");
  std::lock_guard lock(gate(sid).mutex);
  auto m = journal_.get_session(sid);
  if (!m || m->worktree_id.empty() || m->worktree_id != string_field(source, "workspaceId") ||
      (m->provider != "codex" && m->provider != "claude")) {
    return failure("not_found", "No matching chat in this workspace");
  }
  if (active(*m)) return failure("agent_session_conflict", "Wait for the active turn to finish");
  const auto& cursor = m->resume_cursor;
  auto id = string_field(cursor, m->provider == "codex" ? "threadId" : "claudeSessionId");
  auto path = string_field(cursor, "transcriptPath");
  auto home = string_field(cursor, "codexHome");
  if (id.empty() || id.front() == '-' || !fs::is_directory(m->cwd) || journal_.last_reply(sid).is_null()) {
    return failure("not_found", "This chat has no saved conversation to copy");
  }
  namespace disk = std::filesystem;
  std::error_code ec;
  if (m->provider == "codex" && !fs::is_regular_file(path)) {
    disk::path base = home.empty() ? fs::join_path(fs::home_dir(), ".codex") : home;
    disk::recursive_directory_iterator it(base / "sessions", disk::directory_options::skip_permission_denied, ec);
    for (; !ec && it != disk::recursive_directory_iterator(); it.increment(ec)) {
      if (it.depth() >= 3) it.disable_recursion_pending();
      if (it->path().filename().string().ends_with("-" + id + ".jsonl") && !it->is_symlink(ec)) {
        path = it->path().string();
        break;
      }
    }
  }
  if (!disk::path(path).is_absolute() || !fs::is_regular_file(path) ||
      !path.ends_with(id + ".jsonl") || disk::file_size(path, ec) == 0 || ec) {
    return failure("not_found", "No saved provider transcript was found for this chat");
  }
#ifdef __APPLE__
  const char* platform = "darwin";
#else
  const char* platform = "linux";
#endif
  return {{"cliForkSource", {{"sourceAgent", m->provider}, {"agent", m->provider},
                            {"sessionId", id}, {"filePath", path}, {"cwd", m->cwd},
                            {"codexHome", home.empty() ? json(nullptr) : json(home)},
                            {"executionHostPlatform", platform}}}};
}

json AgentSessionService::conversation_rpc(const std::string& method, json p, bool& handled,
                                            const std::atomic<bool>* cancel) {
  if (method == "agent.list") return list_agents();
  if (method == "agent.wait") {
    int seconds = p.value("timeoutSeconds", 60);
    if (seconds < 0 || seconds > 600) return failure("invalid_argument", "Invalid wait duration");
    int ms = p.value("timeoutMs", seconds * 1000);
    auto id = string_field(p, "requestId");
    if (id.empty() || ms < 0 || ms > 600000) return failure("invalid_argument", "Invalid request ID or wait duration");
    return journal_.wait_for_request(id, ms, cancel);
  }
  auto sid = string_field(p, "sessionId", string_field(p, "id"));
  if (method == "agent.show" || method == "agent.read") {
    auto m = journal_.get_session(sid);
    if (!m) return failure("not_found", "Agent session not found");
    if (method == "agent.read") return read_conversation(*m, p.value("limit", 20));
    auto row = conversation_row(*m);
    return {{"orcaSessionId", sid}, {"agent", row}, {"kind", "chat"}, {"places", json::array({row})}};
  }
  const bool launch = method == "agent.launch" || method == "agent.launchReplay";
  if (!launch && method != "agent.send") {
    handled = false;
    return nullptr;
  }
  if (p.contains("envelope")) return failure("invalid_argument", "Unexpected chat envelope");
  const std::string retry = launch ? "retryLaunch" : "retryRequestId";
  const bool replay = p.contains(retry) || p.value("orchestrationReplayOnly", false);
  auto op = string_field(p, retry, string_field(p, launch ? "operationId" : "orchestrationRequestId",
                                               string_field(p, "clientOperationId")));
  if (op.empty() && replay) return failure("invalid_argument", "A retry requires the original operation ID");
  if (op.empty()) op = generate_client_operation_id();
  for (auto key : {"operationId", "orchestrationRequestId", "orchestrationReplayOnly", "retryRequestId", "retryLaunch"}) {
    p.erase(key);
  }
  p["clientOperationId"] = op;
  if (launch) {
    auto surface = string_field(p, "surface", "chat");
    if (surface != "chat" && surface != "terminal") {
      return failure("invalid_argument", "Choose chat or terminal");
    }
    if (p.contains("reuseTerminal") || (p.contains("agentArgs") && !p.at("agentArgs").is_null())) {
      return failure("unsupported", "Reused terminals and custom launch arguments are unavailable");
    }
    if (p.contains("target")) {
      if (string_field(p["target"], "kind") != "existing") {
        return failure("unsupported", "Select an existing workspace");
      }
      p["worktree"] = p["target"].at("worktree");
    }
    if (p.contains("prompt") && p["prompt"].is_object()) {
      if (string_field(p["prompt"], "delivery", "submit") != "submit") {
        return failure("unsupported", "Launch only supports submitting a prompt");
      }
      auto text = p["prompt"].at("text").get<std::string>();
      p["prompt"] = text;
    }
    if (p.contains("sessionOptions")) p["options"] = p["sessionOptions"];
    if (surface == "terminal") return dispatch_session("agent.launch", p, handled, replay);
  } else {
    p["sessionId"] = sid;
    if (p.value("now", false)) p["priority"] = "now";
    p.erase("id");
    p.erase("now");
  }
  return dispatch_session(launch ? "agentSession.create" : "agentSession.send", p, handled, replay);
}

}  // namespace sunshine::agents
