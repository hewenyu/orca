#include "agents/claude_stream_adapter.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"

#include <unistd.h>

#include <map>
#include <sstream>

namespace sunshine::agents {
namespace {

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
  return fs::join_path(fs::home_dir(), ".claude/projects/" + bucket + "/" + uuid + ".jsonl");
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
  if (mode == "plan") {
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
  return t == "/clear" || t == "/reset" || t == "/new" ||
         t.starts_with("/clear ") || t.starts_with("/reset ") || t.starts_with("/new ");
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

bool ClaudeStreamAdapter::send_ndjson(LiveClaude& live, const json& msg) {
  std::string line = msg.dump() + "\n";
  std::lock_guard<std::mutex> lk(live.write_mu);
  size_t off = 0;
  while (off < line.size()) {
    ssize_t w = ::write(live.child.stdin_fd, line.data() + off, line.size() - off);
    if (w <= 0) return false;
    off += static_cast<size_t>(w);
  }
  return true;
}

bool ClaudeStreamAdapter::start_session(const SessionMeta& meta, std::string& err) {
  std::string bin = proc::find_executable_in_path("claude", {"/opt/homebrew/bin", "/usr/local/bin"});
  if (bin.empty()) {
    err = "claude CLI not found in PATH";
    return false;
  }
  std::string ver;
  auto vr = proc::run_sync(bin, {"--version"}, {.timeout_ms = 5000});
  if (vr.exit_code == 0) ver = trim(vr.stdout_data);

  std::string claude_uuid = meta.resume_cursor.value("claudeSessionId", generate_uuid_v4());
  bool exists_on_disk = fs::is_regular_file(claude_transcript_path(meta.cwd, claude_uuid));

  proc::ExecOptions opts;
  opts.cwd = meta.cwd;
  // Pitfall #25: structured chat sets CLAUDE_CODE_ENTRYPOINT=sunshine and EMISSION flag.
  opts.env_override["CLAUDE_CODE_ENTRYPOINT"] = "sunshine";
  opts.env_override["CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS"] = "1";
  opts.env_override["SUNSHINE_SESSION_ID"] = meta.session_id;
  opts.env_override["ORCA_SESSION_ID"] = meta.session_id;

  auto args = build_launch_args(claude_uuid, exists_on_disk, ver, meta.model, meta.mode);
  auto child = proc::spawn_piped(bin, args, opts);
  if (!child.valid()) {
    err = "Failed to spawn claude stream-json";
    return false;
  }

  auto live = std::make_shared<LiveClaude>();
  live->session_id = meta.session_id;
  live->claude_uuid = claude_uuid;
  live->mode = meta.mode;
  live->child = child;
  journal_.update_resume_cursor(meta.session_id, json{{"claudeSessionId", claude_uuid}});

  if (should_await_initialize(ver)) {
    send_ndjson(*live, json{{"type", "control_request"}, {"request_id", "init_" + generate_uuid_v4().substr(0, 6)}, {"request", {{"subtype", "initialize"}}}});
  }

  live->reader = std::thread([this, live]() { read_loop(live); });
  std::lock_guard<std::mutex> lk(mu_);
  live_[meta.session_id] = live;
  return true;
}

void ClaudeStreamAdapter::read_loop(std::shared_ptr<LiveClaude> live) {
  RawLineSplitter splitter;
  char buf[8192];
  while (!live->stop.load()) {
    ssize_t n = ::read(live->child.stdout_fd, buf, sizeof(buf));
    if (n <= 0) break;
    for (const auto& line : splitter.push(std::string_view(buf, static_cast<size_t>(n)))) {
      if (line.empty()) continue;
      json msg = json::parse(line, nullptr, false);
      if (msg.is_discarded() || !msg.is_object()) continue;
      std::string type = msg.value("type", "");

      if (type == "system" && msg.value("subtype", "") == "status") {
        std::string st = msg.value("status", "");
        live->compacting = (st == "compacting");
        if (live->compacting) journal_.update_session_state(live->session_id, "compacting");
      } else if (type == "stream_event") {
        const auto& ev = msg.value("event", json::object());
        if (ev.value("type", "") == "content_block_delta") {
          std::string txt = ev.value("delta", json::object()).value("text", "");
          if (!txt.empty()) journal_.emit_live_delta(live->session_id, "claude_live", txt, false);
        }
      } else if (type == "assistant") {
        const auto& m = msg.value("message", json::object());
        journal_.append_item(live->session_id, "cl_" + generate_uuid_v4().substr(0, 8), json{
            {"role", "assistant"},
            {"blocks", m.value("content", json::array())},
        });
      } else if (type == "result") {
        bool is_err = msg.value("is_error", false);
        journal_.append_item(live->session_id, "turn_" + generate_uuid_v4().substr(0, 8), json{
            {"kind", "turn"},
            {"state", "completed"},
            {"outcome", is_err ? "failed" : "success"},
        });
        journal_.update_session_state(live->session_id, "idle");
      } else if (type == "control_request") {
        std::string rid = msg.value("request_id", "");
        const auto& req = msg.value("request", json::object());
        std::string subtype = req.value("subtype", "");
        if (subtype == "can_use_tool") {
          std::string tool = req.value("tool_name", "");
          bool req_ui = req.value("requires_user_interaction", false);
          if (should_auto_approve(live->mode, tool, req_ui)) {
            send_ndjson(*live, json{
                {"type", "control_response"},
                {"response", {{"subtype", "success"}, {"request_id", rid}, {"response", {{"behavior", "allow"}}}}},
            });
          } else {
            bool is_q = (tool == "AskUserQuestion");
            std::string aid = "cl_perm_" + generate_uuid_v4().substr(0, 8);
            journal_.append_item(live->session_id, aid, json{
                {"kind", is_q ? "question" : "approval"},
                {"approvalId", aid},
                {"requestId", rid},
                {"toolName", tool},
                {"input", req.value("input", json::object())},
                {"resolution", {{"state", "pending"}}},
            });
            journal_.update_session_state(live->session_id, "waiting_input");
            orchestration::PendingApproval pa;
            pa.approval_id = aid;
            pa.session_id = live->session_id;
            pa.tool_name = tool;
            pa.request = req;
            pa.answer_cb = [this, live, rid, tool](const json& ans) {
              bool allow = ans.value("selectedOptionId", "deny") != "deny";
              json decision = allow ? json{{"behavior", "allow"}}
                                    : json{{"behavior", "deny"}, {"message", "Denied by operator"}};
              decision = rewrite_session_approval(decision);
              send_ndjson(*live, json{
                  {"type", "control_response"},
                  {"response", {{"subtype", "success"}, {"request_id", rid}, {"response", decision}}},
              });
              // Pitfall #28: Send set_permission_mode IMMEDIATELY after allowing ExitPlanMode.
              if (allow && tool == "ExitPlanMode") {
                send_ndjson(*live, json{
                    {"type", "control_request"},
                    {"request_id", "mode_" + generate_uuid_v4().substr(0, 6)},
                    {"request", {{"subtype", "set_permission_mode"}, {"mode", "default"}}},
                });
              }
              journal_.update_session_state(live->session_id, "working");
            };
            dock_.register_approval(pa);
          }
        }
      }
    }
  }
}

bool ClaudeStreamAdapter::send_prompt(const std::string& session_id,
                                      const std::vector<std::string>& text_segments,
                                      const json& image_blocks,
                                      const std::string& priority,
                                      std::string& err) {
  for (const auto& s : text_segments) {
    if (is_blocked_slash_command(s)) {
      err = "Blocked slash command in structured chat send";
      return false;
    }
  }
  std::shared_ptr<LiveClaude> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) {
      err = "Claude session not running";
      return false;
    }
    live = it->second;
  }
  std::string eff_prio = resolve_steer_priority(priority, live->compacting);
  journal_.update_session_state(session_id, "working");
  return send_ndjson(*live, json{
      {"type", "user"},
      {"priority", eff_prio},
      {"message", {{"role", "user"}, {"content", build_user_message_content(text_segments, image_blocks)}}},
  });
}

bool ClaudeStreamAdapter::respond_permission(const std::string&,
                                             const std::string& request_id,
                                             const json& response) {
  dock_.answer_approval(json{{"approvalId", request_id}, {"selectedOptionId", response.value("selectedOptionId", "deny")}});
  return true;
}

bool ClaudeStreamAdapter::cancel_turn(const std::string& session_id) {
  std::shared_ptr<LiveClaude> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) return false;
    live = it->second;
  }
  return send_ndjson(*live, json{
      {"type", "control_request"},
      {"request_id", "int_" + generate_uuid_v4().substr(0, 6)},
      {"request", {{"subtype", "interrupt"}}},
  });
}

void ClaudeStreamAdapter::stop_session(const std::string& session_id) {
  std::shared_ptr<LiveClaude> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) return;
    live = std::move(it->second);
    live_.erase(it);
  }
  live->stop.store(true);
  proc::close_piped_child(live->child);
  if (live->reader.joinable()) live->reader.join();
}

void ClaudeStreamAdapter::stop_all() {
  std::vector<std::string> ids;
  {
    std::lock_guard<std::mutex> lk(mu_);
    for (const auto& [id, _] : live_) ids.push_back(id);
  }
  for (const auto& id : ids) stop_session(id);
}

}  // namespace sunshine::agents
