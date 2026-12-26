#include "agents/agy_acp_adapter.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"

#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cstring>
#include <regex>
#include <sstream>

namespace sunshine::agents {

AgyAcpAdapter::AgyAcpAdapter(std::string profile_dir,
                             JournalEngine& journal,
                             orchestration::WorkerDock& dock)
    : profile_dir_(std::move(profile_dir)), journal_(journal), dock_(dock) {}

AgyAcpAdapter::~AgyAcpAdapter() { stop_all(); }

// Pitfall #7: Go binary joins --app-data-dir onto --gemini-dir even if absolute.
// Always pass explicit --gemini-dir and a RELATIVE --app-data-dir slot path.
std::vector<std::string> AgyAcpAdapter::build_launch_args(const std::string& gemini_dir,
                                                          const std::string& relative_app_data_slot,
                                                          const std::vector<std::string>& extra_args) {
  std::string rel = relative_app_data_slot;
  while (!rel.empty() && rel[0] == '/') rel.erase(rel.begin());
  if (rel.empty()) rel = "antigravity";
  std::vector<std::string> args = {
      "--acp",
      "--gemini-dir", gemini_dir,
      "--app-data-dir", rel,
  };
  for (const auto& a : extra_args) args.push_back(a);
  return args;
}

// Pitfall #8: Symlink shared auth/skills/plugins into per-chat slot, NEVER slotDir/mcp.
void AgyAcpAdapter::prepare_slot_symlinks(const std::string& shared_gemini_dir,
                                          const std::string& slot_dir) {
  fs::ensure_dir(slot_dir, 0700);
  for (const char* name : {"auth", "skills", "plugins", "oauth_creds.json", "google_accounts.json"}) {
    std::string src = fs::join_path(shared_gemini_dir, name);
    std::string dst = fs::join_path(slot_dir, name);
    if (!fs::path_exists(src)) continue;
    struct stat lst {};
    if (::lstat(dst.c_str(), &lst) == 0) continue;
    (void)::symlink(src.c_str(), dst.c_str());
  }
  // Explicitly ensure slotDir/mcp is NEVER symlinked from shared dir.
  std::string mcp_dst = fs::join_path(slot_dir, "mcp");
  struct stat mlst {};
  if (::lstat(mcp_dst.c_str(), &mlst) == 0 && S_ISLNK(mlst.st_mode)) {
    ::unlink(mcp_dst.c_str());
  }
}

// Pitfall #10: ACP initialize advertises fs=false, terminal=false, elicitation={form:{}}.
json AgyAcpAdapter::build_initialize_params() {
  return json{
      {"protocolVersion", 1},
      {"clientCapabilities",
       {
           {"fs", {{"readTextFile", false}, {"writeTextFile", false}}},
           {"terminal", false},
           {"elicitation", {{"form", json::object()}}},
       }},
      {"clientInfo", {{"name", "Sunshine"}, {"version", "1.0.0"}}},
  };
}

// Pitfall #9: Force authRoute = "agy-login"; legacy cursor without auth=="agy-login" migrates via session/new.
bool AgyAcpAdapter::needs_auth_route_migration(const json& resume_cursor) {
  if (!resume_cursor.is_object() || resume_cursor.empty()) return false;
  return resume_cursor.value("auth", "") != "agy-login";
}

// Pitfall #9 & #10: _meta.antigravity.systemPrompt.append sent on session/new ONLY, never session/resume.
json AgyAcpAdapter::build_session_request(bool is_resume,
                                          const std::string& cwd,
                                          const std::string& system_prompt_append,
                                          const json& resume_cursor,
                                          const std::string& model,
                                          const std::string& thought_level,
                                          std::string& out_method) {
  bool migrate = is_resume && needs_auth_route_migration(resume_cursor);
  bool use_new = !is_resume || migrate;
  out_method = use_new ? "session/new" : "session/resume";

  json params{{"cwd", cwd}};
  if (!use_new) {
    params["sessionId"] = resume_cursor.value("sessionId", "");
    return params;
  }

  json meta = json::object();
  if (!system_prompt_append.empty()) {
    meta["antigravity"] = {{"systemPrompt", {{"append", system_prompt_append}}}};
  }
  if (!meta.empty()) params["_meta"] = meta;

  if (!model.empty()) params["model"] = model;
  if (!thought_level.empty()) params["thought_level"] = thought_level;
  if (migrate) {
    // Restore <family>-<level> model + thought_level from legacy cursor if present.
    if (params.value("model", "").empty() && resume_cursor.contains("model")) {
      params["model"] = resume_cursor["model"];
    }
    if (params.value("thought_level", "").empty() && resume_cursor.contains("thoughtLevel")) {
      params["thought_level"] = resume_cursor["thoughtLevel"];
    }
    params["authRoute"] = "agy-login";
  }
  return params;
}

// Pitfall #11: Escape /cmd as /\u200bcmd in non-command context blocks.
std::string AgyAcpAdapter::escape_slash_commands_in_context(const std::string& text) {
  static const std::regex kSlashCmd(R"((^|\s)/([a-zA-Z][a-zA-Z0-9_-]*))");
  return std::regex_replace(text, kSlashCmd, "$1/\xE2\x80\x8B$2");
}

// Pitfall #12: interaction_* toolCallId is a user question — NEVER auto-approve in full-access!
bool AgyAcpAdapter::should_auto_approve(const std::string& mode, const std::string& tool_call_id) {
  if (tool_call_id.starts_with("interaction_")) return false;
  return mode == "full-access";
}

json AgyAcpAdapter::build_context_capabilities() {
  return json{
      {"compactInstructions", false},
      {"logout", false},  // Pitfall #11: withhold logout
  };
}

// Pitfall #14 & #15: Poll swarm members.json + child transcripts via raw-byte splitter.
std::vector<std::string> AgyAcpAdapter::poll_swarm_members(const std::string& brain_dir,
                                                           const std::string& conversation_id) {
  std::vector<std::string> ids;
  std::string members_path = fs::join_path(
      brain_dir, conversation_id + "/.system_generated/swarm/members.json");
  auto raw = fs::read_file(members_path, 1024 * 1024);
  if (!raw) return ids;
  json parsed = json::parse(*raw, nullptr, false);
  if (parsed.is_discarded()) return ids;
  const json* arr = parsed.is_array() ? &parsed : (parsed.contains("members") ? &parsed["members"] : nullptr);
  if (arr && arr->is_array()) {
    for (const auto& m : *arr) {
      if (m.is_object() && m.contains("conversationId") && m["conversationId"].is_string()) {
        ids.push_back(m["conversationId"].get<std::string>());
      }
    }
  }
  return ids;
}

bool AgyAcpAdapter::send_rpc(LiveAgy& live, const json& msg) {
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

bool AgyAcpAdapter::start_session(const SessionMeta& meta,
                                  const std::string& system_prompt,
                                  std::string& err) {
  std::string bin = proc::find_executable_in_path("agy", {"/opt/homebrew/bin", "/usr/local/bin"});
  if (bin.empty()) {
    err = "agy CLI not found in PATH";
    return false;
  }
  std::string gemini_dir = fs::join_path(fs::home_dir(), ".gemini");
  std::string rel_slot = "sunshine-slots/" + meta.session_id;
  std::string slot_dir = fs::join_path(gemini_dir, rel_slot);
  prepare_slot_symlinks(gemini_dir, slot_dir);

  proc::ExecOptions opts;
  opts.cwd = meta.cwd;
  opts.env_override["SUNSHINE_SESSION_ID"] = meta.session_id;
  opts.env_override["ORCA_SESSION_ID"] = meta.session_id;
  auto args = build_launch_args(gemini_dir, rel_slot);
  auto child = proc::spawn_piped(bin, args, opts);
  if (!child.valid()) {
    err = "Failed to spawn agy --acp";
    return false;
  }

  auto live = std::make_shared<LiveAgy>();
  live->session_id = meta.session_id;
  live->child = child;
  live->mode = meta.mode;

  // Send ACP initialize.
  send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", "initialize"}, {"params", build_initialize_params()}});

  bool is_resume = !meta.resume_cursor.empty() && meta.resume_cursor.contains("sessionId");
  std::string req_method;
  json req_params = build_session_request(is_resume, meta.cwd, system_prompt,
                                          meta.resume_cursor, meta.model, meta.effort, req_method);
  send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", req_method}, {"params", req_params}});

  live->reader = std::thread([this, live]() { read_loop(live); });
  std::lock_guard<std::mutex> lk(mu_);
  live_[meta.session_id] = live;
  return true;
}

void AgyAcpAdapter::read_loop(std::shared_ptr<LiveAgy> live) {
  RawLineSplitter splitter;  // Pitfall #15: split on raw 0x0a before UTF-8 decoding.
  char buf[8192];
  while (!live->stop.load()) {
    ssize_t n = ::read(live->child.stdout_fd, buf, sizeof(buf));
    if (n <= 0) break;
    auto lines = splitter.push(std::string_view(buf, static_cast<size_t>(n)));
    for (const auto& line : lines) {
      if (line.empty()) continue;
      json msg = json::parse(line, nullptr, false);
      if (msg.is_discarded() || !msg.is_object()) continue;

      if (msg.contains("result") && msg["result"].is_object()) {
        const auto& res = msg["result"];
        if (res.contains("sessionId") && res["sessionId"].is_string()) {
          live->acp_session_id = res["sessionId"].get<std::string>();
          journal_.update_resume_cursor(live->session_id, json{
              {"auth", "agy-login"},
              {"sessionId", live->acp_session_id},
          });
        }
        continue;
      }

      std::string method = msg.value("method", "");
      if (method == "session/request_permission") {
        json req_id = msg.value("id", json(nullptr));
        const auto& p = msg.value("params", json::object());
        std::string tc_id = p.value("toolCallId", p.value("toolCall", json::object()).value("toolCallId", ""));
        if (should_auto_approve(live->mode, tc_id)) {
          send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", req_id}, {"result", {{"outcome", {{"outcome", "selected"}, {"optionId", "allow_once"}}}}}});
        } else {
          std::string aid = "agy_perm_" + generate_uuid_v4().substr(0, 8);
          bool is_question = tc_id.starts_with("interaction_");
          journal_.append_item(live->session_id, aid, json{
              {"kind", is_question ? "question" : "approval"},
              {"approvalId", aid},
              {"requestId", req_id},
              {"toolCallId", tc_id},
              {"params", p},
              {"resolution", {{"state", "pending"}}},
          });
          journal_.update_session_state(live->session_id, "waiting_input");
          orchestration::PendingApproval pa;
          pa.approval_id = aid;
          pa.session_id = live->session_id;
          pa.tool_name = is_question ? "interaction" : "tool";
          pa.request = p;
          pa.answer_cb = [this, live, req_id](const json& ans) {
            std::string opt = ans.value("selectedOptionId", "deny");
            send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", req_id}, {"result", {{"outcome", {{"outcome", "selected"}, {"optionId", opt}}}}}});
            journal_.update_session_state(live->session_id, "working");
          };
          dock_.register_approval(pa);
        }
      } else if (method == "session/update") {
        const auto& upd = msg.value("params", json::object()).value("update", json::object());
        std::string utype = upd.value("sessionUpdate", "");
        if (utype == "agent_message_chunk") {
          std::string txt = upd.value("content", json::object()).value("text", "");
          if (!txt.empty()) journal_.emit_live_delta(live->session_id, "live_msg", txt, false);
        } else if (utype == "agent_message") {
          std::string txt = upd.value("content", json::object()).value("text", "");
          journal_.append_item(live->session_id, "agy_" + generate_uuid_v4().substr(0, 8), json{
              {"role", "assistant"},
              {"blocks", json::array({json{{"type", "text"}, {"text", txt}}})},
          });
        } else if (utype == "turn_end") {
          std::string outcome = upd.value("outcome", "success");
          journal_.append_item(live->session_id, "turn_" + generate_uuid_v4().substr(0, 8), json{
              {"kind", "turn"},
              {"state", "completed"},
              {"outcome", outcome},
          });
          journal_.update_session_state(live->session_id, "idle");
        }
      }
    }
  }
}

bool AgyAcpAdapter::send_prompt(const std::string& session_id,
                                const std::string& text,
                                const json&,
                                std::string& err) {
  std::shared_ptr<LiveAgy> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) {
      err = "Antigravity session not running";
      return false;
    }
    live = it->second;
  }
  journal_.update_session_state(session_id, "working");
  return send_rpc(*live, json{
      {"jsonrpc", "2.0"},
      {"id", live->next_rpc_id++},
      {"method", "session/prompt"},
      {"params",
       {
           {"sessionId", live->acp_session_id},
           {"prompt", json::array({json{{"type", "text"}, {"text", text}}})},
       }},
  });
}

bool AgyAcpAdapter::respond_permission(const std::string& session_id,
                                       const std::string& request_id,
                                       const json& response,
                                       std::string&) {
  dock_.answer_approval(json{{"approvalId", request_id}, {"selectedOptionId", response.value("selectedOptionId", "deny")}});
  return true;
}

bool AgyAcpAdapter::cancel_turn(const std::string& session_id) {
  std::shared_ptr<LiveAgy> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) return false;
    live = it->second;
  }
  return send_rpc(*live, json{{"jsonrpc", "2.0"}, {"method", "session/cancel"}, {"params", {{"sessionId", live->acp_session_id}}}});
}

void AgyAcpAdapter::stop_session(const std::string& session_id) {
  std::shared_ptr<LiveAgy> live;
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

void AgyAcpAdapter::stop_all() {
  std::vector<std::string> ids;
  {
    std::lock_guard<std::mutex> lk(mu_);
    for (const auto& [id, _] : live_) ids.push_back(id);
  }
  for (const auto& id : ids) stop_session(id);
}

}  // namespace sunshine::agents
