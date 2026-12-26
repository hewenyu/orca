#include "agents/claude_stream_adapter.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"

#include <unistd.h>

#include <algorithm>
#include <cctype>
#include <fstream>
#include <map>
#include <sstream>

namespace sunshine::agents {
namespace {

bool has_auth_header(const std::string& headers) {
  std::istringstream input(headers);
  for (std::string line; std::getline(input, line);) {
    auto split = line.find(':');
    if (split == std::string::npos || trim(line.substr(split + 1)).empty()) continue;
    auto key = trim(line.substr(0, split));
    std::transform(key.begin(), key.end(), key.begin(), [](unsigned char ch) { return std::tolower(ch); });
    if (key == "authorization" || key == "x-api-key") return true;
  }
  return false;
}

bool signed_out_at_start(const json& result, HarnessProcess& process) {
  auto account = result.value("account", json::object());
  auto provider = string_field(account, "apiProvider", "firstParty");
  if (provider != "firstParty" || string_field(account, "tokenSource") != "none" ||
      string_field(account, "apiKeySource", "none") != "none") return false;
  const char* headers = std::getenv("ANTHROPIC_CUSTOM_HEADERS");
  json settings;
  std::string ignored;
  if (process.call({{"type", "control_request"}, {"request_id", generate_uuid_v4()},
                    {"request", {{"subtype", "get_settings"}}}}, settings, ignored, 5000) &&
      settings.contains("effective") && settings["effective"].is_object()) {
    auto env = settings["effective"].value("env", json::object());
    if (env.contains("ANTHROPIC_CUSTOM_HEADERS") && env["ANTHROPIC_CUSTOM_HEADERS"].is_string()) {
      return !has_auth_header(string_field(env, "ANTHROPIC_CUSTOM_HEADERS"));
    }
  }
  return !headers || !has_auth_header(headers);
}

bool version_at_least(const std::string& ver, int maj_req, int min_req, int pat_req) {
  int maj = 0, min = 0, pat = 0;
  char dot1 = 0, dot2 = 0;
  std::istringstream iss(ver);
  if (!(iss >> maj >> dot1 >> min >> dot2 >> pat)) return false;
  if (maj != maj_req) return maj > maj_req;
  if (min != min_req) return min > min_req;
  return pat >= pat_req;
}

std::string claude_transcript_path(const std::string& cwd, const std::string& uuid) {
  std::string bucket = claude_project_bucket_name(cwd);
  const char* custom = std::getenv("CLAUDE_CONFIG_DIR");
  auto root = custom && *custom ? std::string(custom) : fs::join_path(fs::home_dir(), ".claude");
  return fs::join_path(root, "projects/" + bucket + "/" + uuid + ".jsonl");
}

}  // namespace

ClaudeStreamAdapter::ClaudeStreamAdapter(std::string profile_dir,
                                         JournalEngine& journal,
                                         orchestration::WorkerDock& dock)
    : profile_dir_(std::move(profile_dir)), journal_(journal), dock_(dock) {}

ClaudeStreamAdapter::~ClaudeStreamAdapter() { stop_all(); }

bool ClaudeStreamAdapter::should_await_initialize(const std::string& cli_version) {
  return version_at_least(cli_version, 2, 1, 326);
}

// Pitfall #25 & #26: --session-id until <uuid>.jsonl physically exists, then --resume; --await-initialize >= 2.1.326.
std::vector<std::string> ClaudeStreamAdapter::build_launch_args(const std::string& session_uuid,
                                                                bool transcript_exists_on_disk,
                                                                const std::string& cli_version,
                                                                const std::string& model,
                                                                const std::string& mode) {
  std::vector<std::string> args = {
      "-p",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--verbose",
      "--permission-prompt-tool", "stdio",
      "--include-partial-messages",
  };
  if (should_await_initialize(cli_version)) {
    args.push_back("--await-initialize");
  }
  if (transcript_exists_on_disk) {
    args.push_back("--resume");
    args.push_back(session_uuid);
  } else {
    args.push_back("--session-id");
    args.push_back(session_uuid);
  }
  if (!model.empty()) {
    args.push_back("--model");
    args.push_back(model);
  }
  if (mode == "accept-edits" || mode == "acceptEdits") {
    args.insert(args.end(), {"--permission-mode", "acceptEdits"});
  } else if (mode == "auto") {
    args.insert(args.end(), {"--permission-mode", "auto"});
  } else if (mode == "plan") {
    args.push_back("--permission-mode");
    args.push_back("plan");
  } else if (mode == "full-access") {
    args.push_back("--permission-mode");
    args.push_back("bypassPermissions");
  }
  return args;
}

// Pitfall #24: Join ALL text segments into ONE trailing {type:"text"} block AFTER all image blocks.
json ClaudeStreamAdapter::build_user_message_content(const std::vector<std::string>& text_segments,
                                                     const json& image_blocks) {
  json blocks = json::array();
  if (image_blocks.is_array()) {
    for (const auto& img : image_blocks) blocks.push_back(img);
  }
  std::string joined;
  for (size_t i = 0; i < text_segments.size(); ++i) {
    if (i > 0 && !joined.empty() && !text_segments[i].empty()) joined += "\n\n";
    joined += text_segments[i];
  }
  blocks.push_back(json{{"type", "text"}, {"text", joined}});
  return blocks;
}

// Pitfall #27: Never auto-approve AskUserQuestion, ExitPlanMode, or requires_user_interaction: true.
bool ClaudeStreamAdapter::should_auto_approve(const std::string& mode,
                                              const std::string& tool_name,
                                              bool requires_user_interaction) {
  if (requires_user_interaction) return false;
  if (tool_name == "AskUserQuestion" || tool_name == "ExitPlanMode") return false;
  return mode == "full-access";
}

// Pitfall #27: Rewrite session approvals to destination: "session".
json ClaudeStreamAdapter::rewrite_session_approval(const json& approval_decision) {
  if (!approval_decision.is_object()) return approval_decision;
  json out = approval_decision;
  if (out.value("scope", "") == "session" || out.value("destination", "") == "localSettings") {
    out["destination"] = "session";
  }
  return out;
}

// Pitfall #28: Format AskUserQuestion answers as "label — description" when description is non-empty.
std::string ClaudeStreamAdapter::format_ask_user_answer(const std::string& label,
                                                        const std::string& description) {
  if (description.empty()) return label;
  return label + " \xE2\x80\x94 " + description;
}

// Pitfall #26: Always call get_context_usage with detail: "summary" (never "full").
json ClaudeStreamAdapter::build_context_usage_request(const std::string& request_id) {
  return json{
      {"type", "control_request"},
      {"request_id", request_id},
      {"request", {{"subtype", "get_context_usage"}, {"detail", "summary"}}},
  };
}

// Pitfall #29: Downgrade steering priority "now" -> "next" during session.compacting.
std::string ClaudeStreamAdapter::resolve_steer_priority(const std::string& requested, bool is_compacting) {
  if (requested == "now" && is_compacting) return "next";
  return requested.empty() ? "next" : requested;
}

// Pitfall #29: Block /clear, /reset, /new in send.
bool ClaudeStreamAdapter::is_blocked_slash_command(const std::string& text) {
  std::string t = trim(text);
  t = t.substr(0, t.find_first_of(" \t\r\n"));
  return t == "/clear" || t == "/reset" || t == "/new";
}

// Pitfall #30: Follow logicalParentUuid across compact_boundary.
std::string ClaudeStreamAdapter::follow_logical_parent(const std::vector<json>& transcript_records,
                                                       const std::string& start_uuid) {
  std::map<std::string, json> by_uuid;
  for (const auto& rec : transcript_records) {
    if (rec.is_object() && rec.contains("uuid") && rec["uuid"].is_string()) {
      by_uuid[rec["uuid"].get<std::string>()] = rec;
    }
  }
  std::string cur = start_uuid;
  for (int hops = 0; hops < 64; ++hops) {
    auto it = by_uuid.find(cur);
    if (it == by_uuid.end()) break;
    const auto& r = it->second;
    if (r.value("subtype", "") == "compact_boundary" && r.contains("logicalParentUuid") && r["logicalParentUuid"].is_string()) {
      cur = r["logicalParentUuid"].get<std::string>();
      continue;
    }
    if (r.contains("parentUuid") && r["parentUuid"].is_string()) {
      cur = r["parentUuid"].get<std::string>();
      continue;
    }
    break;
  }
  return cur;
}

bool ClaudeStreamAdapter::checkpoint_exists(const std::string& cwd, const json& cursor) {
  auto source = string_field(cursor, "forkClaudeSessionId");
  auto uuid = string_field(cursor, "resumeSessionAt");
  if (source.size() != 36 || source.find_first_not_of("0123456789abcdefABCDEF-") != std::string::npos ||
      uuid.size() != 36 || uuid.find_first_not_of("0123456789abcdefABCDEF-") != std::string::npos) return false;
  std::ifstream stream(claude_transcript_path(cwd, source));
  for (std::string line; std::getline(stream, line);) {
    if (line.find(uuid) == std::string::npos) continue;
    auto record = json::parse(line, nullptr, false);
    if (record.is_object() && string_field(record, "type") == "assistant" &&
        string_field(record, "uuid") == uuid && string_field(record, "sessionId") == source) return true;
  }
  return false;
}

bool ClaudeStreamAdapter::start_session(const SessionMeta& meta, std::string& err, bool& signed_out) {
  signed_out = false;
  auto bin = agent_executable("claude");
  if (bin.empty()) {
    err = "Claude Code CLI not found in PATH";
    return false;
  }
  stop_session(meta.session_id);
  auto version = proc::run_sync(bin, {"--version"}, {.timeout_ms = 5000});
  auto ver = trim(version.stdout_data);
  auto live = std::make_shared<LiveClaude>(meta, journal_, dock_);
  live->claude_uuid = string_field(meta.resume_cursor, "claudeSessionId", generate_uuid_v4());
  bool resume = fs::is_regular_file(claude_transcript_path(meta.cwd, live->claude_uuid));
  auto args = build_launch_args(live->claude_uuid, resume, ver, meta.model, meta.planning ? "plan" : meta.mode);
  auto cursor = meta.resume_cursor;
  if (!resume && cursor.contains("forkClaudeSessionId")) {
    if (!checkpoint_exists(meta.cwd, cursor)) {
      err = "The saved Claude Code reply is unavailable. Restore its transcript before continuing.";
      return false;
    }
    args.insert(args.end(), {"--resume", cursor.at("forkClaudeSessionId").get<std::string>(),
                             "--fork-session", "--resume-session-at", cursor.at("resumeSessionAt").get<std::string>()});
  } else if (resume) {
    cursor.erase("forkClaudeSessionId");
    cursor.erase("resumeSessionAt");
  }
  if (!meta.system_prompt.empty()) args.insert(args.end(), {"--append-system-prompt", meta.system_prompt});
  if (!meta.effort.empty()) args.insert(args.end(), {"--effort", meta.effort});
  proc::ExecOptions opts;
  opts.cwd = meta.cwd;
  opts.env_override["CLAUDE_CODE_ENTRYPOINT"] = "sunshine";
  opts.env_override["CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS"] = "1";
  set_session_environment(opts, profile_dir_, meta.session_id, meta.worktree_id);
  opts.env_unset = {"CLAUDECODE"};
  if (!live->process.start(bin, args, opts, [this, live](const auto& frame) { receive(live, frame); },
                           [live](const auto& reason) { live->disconnected(reason); }, err)) return false;
  SessionStartup startup(live->process);
  if (should_await_initialize(ver)) {
    json result;
    json init{{"type", "control_request"}, {"request_id", generate_uuid_v4()},
              {"request", {{"subtype", "initialize"}}}};
    if (!live->process.call(init, result, err)) {
      err = "Claude Code: " + err;
      return false;
    }
    if (result.is_object()) {
      if (signed_out_at_start(result, live->process)) {
        signed_out = true;
        err = "Claude Code is not signed in. Sign in with the Claude CLI and retry.";
        return false;
      }
      for (const auto& model : result.value("models", json::array())) {
        auto id = string_field(model, "value");
        if (id.empty()) continue;
        live->models.push_back({{"id", id}, {"label", string_field(model, "displayName", id)},
                                {"isDefault", id == "default"}, {"efforts", json::array()}});
      }
      for (const auto& cmd : result.value("commands", json::array())) {
        auto name = string_field(cmd, "name");
        if (!name.empty()) live->commands.push_back({{"name", name}, {"description", string_field(cmd, "description")}});
      }
    }
  }
  cursor["claudeSessionId"] = live->claude_uuid;
  cursor["transcriptPath"] = claude_transcript_path(meta.cwd, live->claude_uuid);
  if (!journal_.update_resume_cursor(meta.session_id, cursor)) {
    err = "Cannot save Claude Code session";
    return false;
  }
  live->ready = true;
  return sessions_.add(live, startup, err);
}

void ClaudeStreamAdapter::receive(const std::shared_ptr<LiveClaude>& live, const json& frame) {
  const auto& sid = live->session_id;
  auto type = string_field(frame, "type");
  auto subtype = string_field(frame, "subtype");
  if (type == "control_response") {
    const auto& response = frame.at("response");
    auto id = string_field(response, "request_id");
    {
      std::lock_guard lock(live->info_mu);
      if (id.empty() || id != live->permission_request) return;
      live->permission_request.clear();
    }
    if (string_field(response, "subtype") == "success") {
      live->planning = false;
      if (auto meta = journal_.get_session(sid)) {
        meta->planning = false;
        journal_.update_options(*meta);
      }
    } else {
      journal_.append_item(sid, "status_" + id,
          {{"kind", "status"}, {"tone", "error"}, {"text", "Claude Code rejected the permission mode change"}});
    }
    return;
  }
  if (type == "control_request") return prompt(live, frame);
  if (type == "control_cancel_request") {
    auto entry = live->prompts.extract(string_field(frame, "request_id"));
    if (!entry.empty()) {
      dock_.remove_approval(entry.mapped());
      journal_.resolve_prompt(sid, entry.mapped(), json::object(), true);
    }
    return;
  }
  if (!live->in_flight) return;
  if (type == "system" && (subtype == "status" || subtype == "compact_boundary")) {
    bool compacting = string_field(frame, "status") == "compacting";
    if (live->compacting.exchange(compacting) != compacting) {
      journal_.update_session_state(sid, compacting ? "compacting" : "working");
    }
  } else if (type == "stream_event" && frame.contains("event")) {
    const auto& event = frame.at("event");
    if (string_field(event, "type") == "content_block_delta") {
      auto text = string_field(event.value("delta", json::object()), "text");
      if (text.empty()) return;
      if (live->message_id.empty()) live->message_id = "claude_" + generate_uuid_v4();
      live->delta(live->message_id, text);
      live->received_content = true;
    }
  } else if ((type == "assistant" || type == "user") && frame.contains("message")) {
    const auto& message = frame.at("message");
    if (!message.contains("content") || !message.at("content").is_array()) return;
    std::string text;
    for (const auto& block : message.at("content")) {
      auto kind = string_field(block, "type");
      if (kind == "text" && type == "assistant") {
        text += string_field(block, "text");
      } else if (kind == "tool_use") {
        auto call_id = string_field(block, "id");
        if (call_id.empty()) continue;
        auto key = "claude_tool_" + generate_uuid_v4();
        live->tool_items[call_id] = key;
        journal_.append_item(sid, key, {{"kind", "tool-call"}, {"callId", call_id}, {"state", "running"},
                                        {"name", string_field(block, "name")}, {"input", block.value("input", json::object())}});
      } else if (kind == "tool_result") {
        auto entry = live->tool_items.extract(string_field(block, "tool_use_id"));
        if (entry.empty()) continue;
        auto row = journal_.get_item(sid, entry.mapped());
        if (!row.contains("body")) continue;
        row["body"]["state"] = block.value("is_error", false) ? "failed" : "completed";
        journal_.append_item(sid, entry.mapped(), row["body"]);
      }
    }
    if (!text.empty()) {
      if (live->message_id.empty()) live->message_id = "claude_" + generate_uuid_v4();
      auto uuid = string_field(frame, "uuid");
      json checkpoint = nullptr;
      if (!uuid.empty()) checkpoint = {{"forkClaudeSessionId", live->claude_uuid}, {"resumeSessionAt", uuid}};
      live->flush(live->message_id, text, checkpoint);
      live->message_id.clear();
      live->received_content = true;
    }
  } else if (type == "result") {
    live->in_flight = false;
    bool failed = frame.value("is_error", false) || subtype.starts_with("error");
    auto result = string_field(frame, "result");
    bool stopped = live->cancelling;
    if (!stopped && !failed && !live->received_content && !result.empty()) {
      live->flush("claude_" + generate_uuid_v4(), result);
    }
    if (failed && result.empty()) {
      for (const auto& error : frame.value("errors", json::array())) {
        if (!result.empty()) result += "\n";
        result += provider_error(error);
      }
      if (result.empty()) result = "Claude Code failed: " + subtype;
    }
    live->message_id.clear();
    live->prompts.clear();
    live->tool_items.clear();
    live->finish(stopped ? "cancellation" : failed ? "failure" : "success", failed && !stopped ? result : "");
  }
}

bool ClaudeStreamAdapter::send_prompt(const std::string& sid, const std::vector<std::string>& texts,
                                       const json& images, const std::string& priority, std::string& err) {
  auto live = sessions_.get(sid);
  if (!live || !live->process.alive()) {
    err = "Claude Code session not running";
    return false;
  }
  for (const auto& s : texts) {
    if (is_blocked_slash_command(s)) {
      err = "This slash command cannot run inside structured chat";
      return false;
    }
  }
  if (!live->in_flight.exchange(true)) live->received_content = false;
  json user{{"type", "user"}, {"priority", resolve_steer_priority(priority, live->compacting)},
            {"session_id", live->claude_uuid}, {"parent_tool_use_id", nullptr},
            {"message", {{"role", "user"}, {"content", build_user_message_content(texts, images)}}}};
  if (live->process.send(user)) return true;
  live->in_flight = false;
  err = "Could not send prompt to Claude Code";
  return false;
}

bool ClaudeStreamAdapter::cancel_turn(const std::string& sid) {
  auto live = sessions_.get(sid);
  if (!live || !live->in_flight) return false;
  if (live->cancelling.exchange(true)) return true;
  if (live->process.send({{"type", "control_request"}, {"request_id", generate_uuid_v4()},
                          {"request", {{"subtype", "interrupt"}}}})) return true;
  live->cancelling = false;
  return false;
}

void ClaudeStreamAdapter::stop_session(const std::string& sid) {
  sessions_.stop(sid);
  dock_.drop_session_prompts(sid);
}

void ClaudeStreamAdapter::stop_all() { sessions_.stop_all(); }

}  // namespace sunshine::agents
