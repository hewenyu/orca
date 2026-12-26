#include "agents/agent_session_service.hpp"
#include "agents/tool_journal.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

#include <algorithm>
#include <set>

namespace sunshine::agents {

AgentSessionService::AgentSessionService(std::string profile_dir, JournalEngine& journal,
                                         AttachmentStore& attachments, AgentHookServer& hooks,
                                         orchestration::WorkerDock& dock, storage::CatalogStore& catalog,
                                         storage::SessionStore& tabs, const storage::SettingsStore& settings)
    : journal_(journal), attachments_(attachments), hooks_(hooks), dock_(dock),
      catalog_(catalog), tabs_(tabs), settings_(settings), agy_(profile_dir, journal, dock),
      codex_(profile_dir, journal, dock), claude_(profile_dir, journal, dock) {}

AgentSessionService::~AgentSessionService() { stop_all(); }

void AgentSessionService::start() {
  status_subscription_ = journal_.subscribe_status([this](const json& ev) {
    const auto sid = string_field(ev, "sessionId");
    if (sid.empty()) return;
    record_activity(sid);
    if (string_field(ev, "state") == "idle") schedule(sid);
  });
  queue_thread_ = std::thread([this]() { watch_queue(); });
}

void AgentSessionService::stop_all() {
  {
    std::lock_guard lock(queue_mu_);
    if (stopping_) return;
    stopping_ = true;
    queue_cv_.notify_all();
  }
  journal_.stop_waits();
  models_.stop();
  if (status_subscription_) journal_.unsubscribe_status(status_subscription_);
  if (queue_thread_.joinable()) queue_thread_.join();
  agy_.stop_all();
  codex_.stop_all();
  claude_.stop_all();
}

AgentSessionService::SessionGate& AgentSessionService::gate(const std::string& sid) {
  return sessions_[std::hash<std::string>{}(sid) % sessions_.size()];
}

json AgentSessionService::failure(const std::string& code, const std::string& message) {
  return {{"ok", false}, {"error", {{"code", code}, {"message", message}}}};
}

json AgentSessionService::session_info(const SessionMeta& m) {
  return {{"sessionId", m.session_id}, {"orcaSessionId", m.session_id},
          {"agent", m.provider}, {"provider", m.provider}, {"kind", "chat"},
          {"worktreeId", m.worktree_id}, {"tabId", m.tab_id}, {"cwd", m.cwd},
          {"title", m.title}, {"state", m.state}, {"mode", m.mode}, {"model", m.model},
          {"interactionMode", m.planning ? "plan" : "default"}, {"effort", m.effort}, {"epoch", m.epoch}, {"liveTextShown", m.live_text_shown},
          {"updatedAt", m.updated_at}};
}

bool AgentSessionService::active(const SessionMeta& m) {
  return m.state != "idle" && m.state != "error";
}

bool AgentSessionService::valid_mode(const std::string& agent, const std::string& mode) {
  return mode == "ask" || mode == "full-access" || mode == "auto" ||
         (mode == "accept-edits" && agent != "codex");
}

ShellPolicy AgentSessionService::launch_policy() const {
  return shell_policy(settings_.get_settings().at("settings"));
}

json AgentSessionService::installed_agents() {
  auto search = agent_search_path();
  auto check = [&](const std::string& id, const char* bin, const char* label) {
    auto path = agent_executable(bin, search);
    json capabilities{{"steering", "inject"}, {"imagePrompts", true},
                      {"approvalEnforcement", id == "codex" ? "provider" : "orca"}};
    capabilities["fork"] = id == "antigravity" ? "portable" : "checkpoint";
    capabilities["rewind"] = true;
    if (id == "antigravity") capabilities["portableRewind"] = true;
    return json{{"id", id}, {"agent", id}, {"label", label}, {"installed", !path.empty()},
                {"executable", path}, {"default", id == "claude"}, {"supportsChat", true},
                {"capabilities", capabilities}};
  };
  return {{"agents", json::array({check("antigravity", "agy", "Antigravity"),
                                  check("claude", "claude", "Claude Code"),
                                  check("codex", "codex", "Codex")})}};
}

json AgentSessionService::provider_info(const SessionMeta& m) {
  if (m.provider == "antigravity") return agy_.info(m.session_id);
  if (m.provider == "codex") return codex_.info(m.session_id);
  return claude_.info(m.session_id);
}

json AgentSessionService::options(const SessionMeta& m) {
  json current{{"permissionMode", m.mode}};
  json rewind_support{{"supported", true}};
  if (m.provider == "antigravity") rewind_support["portable"] = true;
  if (!m.model.empty()) current["model"] = m.model;
  if (!m.effort.empty()) current["effort"] = m.effort;
  if (m.provider != "antigravity") current["interactionMode"] = m.planning ? "plan" : "default";
  return {{"current", current}, {"models", provider_info(m).value("models", json::array())},
          {"conversationCommands", m.provider == "antigravity" ? json::array({"clear"}) : json::array({"clear", "compact"})},
          {"acceptsImages", m.provider != "antigravity" || agy_.accepts_images(m.session_id)},
          {"compactInstructions", m.provider == "claude"},
          {"rewind", rewind_support}, {"sessionNeverStarted", m.resume_cursor.empty()},
          {"forkSupport", "supported"},
          {"steering", "inject"},
          {"options", {{"mode", m.mode}, {"model", m.model}, {"effort", m.effort}}}};
}

json AgentSessionService::read_catalog(const json& p, const std::atomic<bool>* cancel) {
  auto sid = string_field(p, "sessionId");
  auto agent = string_field(p, "agent");
  if (agent == "agy") agent = "antigravity";
  if (agent == "claude-code") agent = "claude";
  auto selector = string_field(p, "worktree", string_field(p, "worktreeId"));
  auto cwd = fs::home_dir();
  json models = json::array();
  const json unknown{{"origin", "unknown"}};
  if (!selector.empty()) {
    auto wt = catalog_.find_worktree(selector);
    if (!wt) return unknown;
    cwd = string_field(*wt, "path");
  }
  if (!sid.empty()) {
    auto meta = journal_.get_session(sid);
    if (!meta || (!agent.empty() && meta->provider != agent) || (!selector.empty() && cwd != meta->cwd)) return unknown;
    agent = meta->provider;
    cwd = meta->cwd;
    models = provider_info(*meta).value("models", json::array());
  }
  if (!fs::is_directory(cwd)) return unknown;
  return models_.read(agent, cwd, models, launch_policy(), p.value("relist", false), p.value("waitForListing", false), cancel);
}

json AgentSessionService::dispatch_rpc(const std::string& method, const json& p, bool& handled,
                                        const std::atomic<bool>* cancel) {
  handled = true;
  try {
    if (method == "aiVault.prepareSessionResume") return terminal_fork(p);
    if (method == "agentSessionAttachment.uploadStart") return attachments_.upload_start(p);
    if (method == "agentSessionAttachment.uploadAppend") return attachments_.upload_append(p);
    if (method == "agentSessionAttachment.uploadCommit") return attachments_.upload_commit(p);
    if (method == "agentSessionAttachment.uploadAbort") return attachments_.upload_abort(p);
    if (method == "agentSessionAttachment.read") return attachments_.read(p);
    if (method == "agentSessionAttachment.readTextChunk") return attachments_.read_text_chunk(p);
    if (method == "agentStatus.getAuthority") {
      auto pk = string_field(p, "paneKey");
      if (pk.empty()) return hooks_.get_authority();
      for (const auto& row : hooks_.get_snapshot()) {
        if (string_field(row, "paneKey") == pk && !row.contains("structuredHost")) {
          return {{"status", row}, {"ended", false}};
        }
      }
      return nullptr;
    }
    if (method == "agentStatus.getSnapshot") return hooks_.get_snapshot();
    if (method == "preflight.detectAgents") {
      auto agents = installed_agents();
      json found = json::array();
      for (const auto& agent : agents["agents"]) {
        if (agent["installed"] == true) found.push_back(agent["agent"]);
      }
      return {{"agents", found}};
    }
    if (method == "agent.installed" || method == "agentSession.agents") return installed_agents();
    if (method.starts_with("agent.")) return conversation_rpc(method, p, handled, cancel);
    if (method == "agentSession.modelCatalog") return read_catalog(p, cancel);
    if (method == "agentSession.history") return journal_.history(p);
    if (method.starts_with("agentSession.")) return dispatch_session(method, p, handled, false, cancel);
    handled = false;
    return nullptr;
  } catch (const json::exception&) {
    if (p.contains("envelope")) {
      return {{"ok", false}, {"refusal", {{"code", "agent_session_operation_invalid"},
                                           {"message", "Malformed agent session request"}}}};
    }
    return failure("invalid_params", "Malformed agent session request");
  } catch (const std::exception& e) {
    return failure("agent_session_failed", e.what());
  }
}

json AgentSessionService::dispatch_session(const std::string& method, const json& input, bool& handled,
                                           bool replay_only, const std::atomic<bool>* cancel) {
  const bool structured = input.contains("envelope");
  const auto envelope = input.value("envelope", json::object());
  const auto& identity = structured ? envelope : input;
  const auto sid = string_field(identity, "sessionId");
  auto op = string_field(identity, "clientOperationId");
  const bool create = method == "agentSession.create" || method == "agentSession.ensure";
  auto refuse = [&](const std::string& code, const std::string& message) -> json {
    if (!structured) return failure(code, message);
    return {{"ok", false}, {"refusal", {{"code", code}, {"message", message}}}};
  };
  if (method == "agentSession.sendRecorded") {
    auto id = string_field(input, "clientMessageId");
    return {{"recorded", !sid.empty() && !id.empty() && !journal_.request_status(id, sid).is_null()}};
  }
  if (method == "agentSession.currentRequests") return journal_.current_requests(sid);
  if (method == "agentSession.item") {
    auto item = journal_.get_item(sid, string_field(input, "itemId"));
    if (item.contains("error")) return item;
    const auto kind = string_field(item.at("body"), "kind");
    if ((kind == "tool-call" || kind == "diff") && item.dump().size() > 7 * 1024 * 1024) {
      limit_tool_details(item, 512 * 1024);
    }
    return {{"ok", true}, {"item", std::move(item)}};
  }
  if (method == "agentSession.options" || method == "agentSession.commands" ||
      method == "agentSession.toolCaller" || method == "agentSession.liveTextShown") {
    auto meta = journal_.get_session(sid);
    if (!meta) return failure("not_found", "Agent session not found");
    if (method == "agentSession.options") return options(*meta);
    if (method == "agentSession.commands") {
      if (meta->provider == "codex") {
        auto skills = codex_.skill_commands(*meta, cancel);
        if (skills.is_null() && fs::is_directory(meta->cwd)) {
          auto listing = models_.read("codex", meta->cwd, json::array(), launch_policy(),
                                      false, true, cancel, CatalogQuery::skills);
          skills = listing.value("commands", json::array());
        }
        json commands = json::array({{{"name", "clear"}, {"kind", "command"}},
                                     {{"name", "compact"}, {"kind", "command"}}});
        for (auto& skill : skills) commands.push_back(std::move(skill));
        return {{"commands", std::move(commands)}};
      }
      auto commands = provider_info(*meta).value("commands", json::array());
      for (auto& cmd : commands) {
        if (!cmd.contains("kind")) cmd["kind"] = "command";
      }
      return {{"commands", commands}};
    }
    if (method == "agentSession.toolCaller") return {{"ok", true}, {"sessionId", sid}, {"provider", meta->provider}};
    journal_.set_live_text_shown(sid, input.value("shown", true));
    return {{"ok", true}};
  }
  static const std::set<std::string> mutations = {
      "agentSession.send", "agentSession.setOption", "agentSession.cancel", "agentSession.delete",
      "agentSession.respondToApproval", "agentSession.respondToQuestion", "agentSession.rewind",
      "agentSession.rewindCheckpoint", "agentSession.reveal", "agentSession.backgroundCommand",
      "agentSession.conversationCommand", "agentSession.queuedMessageDelete", "agentSession.queuedMessageEditHold",
      "agentSession.queuedMessageMove", "agentSession.queuedMessageUpdate", "agentSession.queuedMessageSend",
      "agentSession.queuedMessagesResume"};
  if (!create && method != "agent.launch" && !mutations.contains(method)) {
    handled = false;
    return nullptr;
  }
  if (structured && (sid.empty() || op.empty() || !envelope.contains("expectedRuntimeFence") ||
                     input.contains("sessionId") || input.contains("clientOperationId"))) {
    return refuse("agent_session_operation_invalid", "Incomplete or ambiguous agent session identity");
  }
  auto fingerprint = JournalEngine::compute_envelope_fingerprint(method, input);
  if (structured && string_field(envelope, "payloadFingerprint") != fingerprint) {
    return refuse("agent_session_operation_invalid", "The operation fingerprint does not match its payload");
  }
  std::unique_lock operation(operations_[std::hash<std::string>{}(op) % operations_.size()], std::defer_lock);
  if (!op.empty()) operation.lock();
  std::lock_guard lock(gate(sid).mutex);
  if (auto cached = journal_.lookup_envelope(op, fingerprint)) {
    if (cached->contains("error")) {
      return refuse("agent_session_operation_conflict", "Operation ID already used with another payload");
    }
    return *cached;
  }
  if (replay_only) return failure("agent_replay_unavailable", "No matching receipt. Nothing was sent.");
  if (method == "agent.launch") {
    if (!launch_terminal_) return failure("agent_launch_surface_unavailable", "Terminal service unavailable");
    auto result = launch_terminal_(input);
    if (!result.contains("error")) journal_.save_envelope(op, fingerprint, result);
    return result;
  }
  if (structured) {
    auto fence = envelope.at("expectedRuntimeFence");
    auto meta = journal_.get_session(sid);
    if ((create && !fence.is_null()) || (!create && (!meta || fence != journal_.fence(meta->epoch)))) {
      auto stale = refuse("agent_session_checkpoint_stale", "Chat has changed. Refresh it before retrying.");
      if (meta) stale["refusal"]["currentFence"] = journal_.fence(meta->epoch);
      return stale;
    }
  }
  auto p = input;
  if (!sid.empty()) p["sessionId"] = sid;
  if (!op.empty()) p["clientOperationId"] = op;
  json result;
  auto existing = method == "agentSession.ensure" ? journal_.get_session(sid) : std::nullopt;
  if (existing) {
    result = {{"ok", true}, {"value", {{"sessionId", sid}, {"tabId", existing->tab_id}}},
              {"sessionId", sid}, {"session", session_info(*existing)}};
  } else {
    result = create ? create_session(p) : mutate(method, p);
  }
  if (result.contains("error")) {
    if (!structured) return result;
    const auto& detail = result.at("error");
    auto code = string_field(detail, "code");
    if (code == "unsupported") code = "structured_agent_session_unsupported";
    else if (!code.starts_with("agent_session_")) code = "agent_session_operation_invalid";
    return refuse(code, string_field(detail, "message", "Could not perform chat operation"));
  }
  if (structured && !result.contains("value")) {
    result.erase("ok");
    result = {{"ok", true}, {"value", std::move(result)}};
  }
  if (result.value("ok", true)) {
    if (!structured && !op.empty() && (create || method == "agentSession.send")) {
      add_receipt(result, p, fingerprint, create);
    }
    journal_.save_envelope(op, fingerprint, result);
  }
  return result;
}

}  // namespace sunshine::agents
