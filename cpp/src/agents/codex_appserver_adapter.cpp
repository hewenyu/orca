#include "agents/codex_appserver_adapter.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"

#include <unistd.h>

#include <algorithm>
#include <sstream>

namespace sunshine::agents {

CodexAppServerAdapter::CodexAppServerAdapter(std::string profile_dir,
                                             JournalEngine& journal,
                                             orchestration::WorkerDock& dock)
    : profile_dir_(std::move(profile_dir)), journal_(journal), dock_(dock) {}

CodexAppServerAdapter::~CodexAppServerAdapter() { stop_all(); }

// Pitfall #16: Disable TUI hooks via ONE inline TOML table before user args.
std::vector<std::string> CodexAppServerAdapter::build_launch_args(
    const std::vector<std::string>& disabled_hook_keys,
    const std::vector<std::string>& extra_args) {
  std::vector<std::string> args;
  if (!disabled_hook_keys.empty()) {
    std::string table = "{";
    for (size_t i = 0; i < disabled_hook_keys.size(); ++i) {
      if (i > 0) table += ",";
      table += "\"" + disabled_hook_keys[i] + "\"={enabled=false}";
    }
    table += "}";
    args.push_back("-c");
    args.push_back("hooks.state=" + table);
  }
  for (const auto& a : extra_args) args.push_back(a);
  args.push_back("app-server");
  args.push_back("--listen");
  args.push_back("stdio://");
  return args;
}

// Pitfall #17: Include extensions: {"openai/standard-form-input": {}} in initialize.
json CodexAppServerAdapter::build_initialize_params() {
  return json{
      {"clientInfo", {{"name", "Sunshine"}, {"title", "Sunshine"}, {"version", "1.0.0"}}},
      {"capabilities", {{"experimentalApi", true}}},
      {"extensions", {{"openai/standard-form-input", json::object()}}},
  };
}

// Pitfall #18: ask MUST use sandbox: 'read-only'; full-access MUST omit approvalsReviewer.
json CodexAppServerAdapter::build_thread_policy(const std::string& mode) {
  if (mode == "full-access") {
    return json{
        {"sandbox", "danger-full-access"},
        {"approvalPolicy", "never"},
    };
  }
  if (mode == "auto") {
    return json{
        {"sandbox", "workspace-write"},
        {"approvalPolicy", "on-request"},
        {"approvalsReviewer", "user"},
    };
  }
  // ask / plan default to read-only sandbox.
  return json{
      {"sandbox", "read-only"},
      {"approvalPolicy", "on-request"},
      {"approvalsReviewer", "user"},
  };
}

// Pitfall #20: Rewind uses thread/revert {threadId, beforeTurnId}.
json CodexAppServerAdapter::build_revert_request(int id,
                                                 const std::string& thread_id,
                                                 const std::string& before_turn_id) {
  return json{
      {"jsonrpc", "2.0"},
      {"id", id},
      {"method", "thread/revert"},
      {"params", {{"threadId", thread_id}, {"beforeTurnId", before_turn_id}}},
  };
}

// Pitfall #19: Read-only threads force mcp_servers.<name>.enabled=false; refuse if MDM locks any enabled.
bool CodexAppServerAdapter::can_disable_mcp_for_readonly(const json& config_read_resp,
                                                         std::vector<std::string>& disable_overrides,
                                                         std::string& err) {
  disable_overrides.clear();
  if (!config_read_resp.is_object()) return true;
  if (!config_read_resp.contains("mcp_servers") || !config_read_resp["mcp_servers"].is_object()) {
    return true;
  }
  for (const auto& [name, cfg] : config_read_resp["mcp_servers"].items()) {
    if (!cfg.is_object()) continue;
    bool enabled = cfg.value("enabled", true);
    bool mdm_locked = cfg.value("mdmLocked", false) || cfg.value("managed", false);
    if (enabled && mdm_locked) {
      err = "MDM policy locks enabled MCP server '" + name + "' in read-only mode";
      return false;
    }
    if (enabled) {
      disable_overrides.push_back("mcp_servers." + name + ".enabled=false");
    }
  }
  return true;
}

bool CodexAppServerAdapter::should_retry_thread_error(const std::string& err_msg) {
  return err_msg.find("is closing") != std::string::npos ||
         err_msg.find("active writer") != std::string::npos;
}

// Pitfall #23: Preserve user comments; clamp interrupt/session_end timeout to 1..3s.
std::string CodexAppServerAdapter::patch_config_toml_trusted_hash(const std::string& existing_toml,
                                                                  const std::string& hook_key,
                                                                  const std::string& sha256_hex,
                                                                  int timeout_seconds,
                                                                  bool clamp_interrupt_or_end) {
  int t = clamp_interrupt_or_end ? std::clamp(timeout_seconds, 1, 3) : std::max(1, timeout_seconds);
  std::string section = "[hooks.state.\"" + hook_key + "\"]";
  std::string block = section + "\ntrusted_hash = \"sha256:" + sha256_hex + "\"\ntimeout = " + std::to_string(t) + "\n";

  auto pos = existing_toml.find(section);
  if (pos == std::string::npos) {
    std::string out = existing_toml;
    if (!out.empty() && out.back() != '\n') out.push_back('\n');
    if (!out.empty()) out.push_back('\n');
    out += block;
    return out;
  }
  // Replace only keys in matching section while preserving comments outside it.
  auto next_sec = existing_toml.find("\n[", pos + section.size());
  std::string prefix = existing_toml.substr(0, pos);
  std::string suffix = next_sec == std::string::npos ? "" : existing_toml.substr(next_sec + 1);
  return prefix + block + (suffix.empty() ? "" : "\n" + suffix);
}

// Pitfall #21: Detect activeTurnNotSteerable with turnKind == 'compact'.
bool CodexAppServerAdapter::is_compact_not_steerable(const json& error_obj) {
  if (!error_obj.is_object()) return false;
  std::string code = error_obj.value("code", "");
  if (code != "activeTurnNotSteerable" &&
      error_obj.value("message", "").find("activeTurnNotSteerable") == std::string::npos) {
    return false;
  }
  const auto& data = error_obj.value("data", json::object());
  return data.value("turnKind", error_obj.value("turnKind", "")) == "compact";
}

bool CodexAppServerAdapter::send_rpc(LiveCodex& live, const json& msg) {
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

bool CodexAppServerAdapter::start_session(const SessionMeta& meta, std::string& err) {
  std::string bin = proc::find_executable_in_path("codex", {"/opt/homebrew/bin", "/usr/local/bin"});
  if (bin.empty()) {
    err = "codex CLI not found in PATH";
    return false;
  }
  proc::ExecOptions opts;
  opts.cwd = meta.cwd;
  // Pitfall #22: unset CODEX_HOME / ORCA_CODEX_HOME when resuming real-home sessions.
  if (meta.resume_cursor.value("realHome", false)) {
    opts.env_unset = {"CODEX_HOME", "ORCA_CODEX_HOME"};
  }
  opts.env_override["SUNSHINE_SESSION_ID"] = meta.session_id;
  opts.env_override["ORCA_SESSION_ID"] = meta.session_id;

  auto args = build_launch_args({"sunshine-tui"});
  auto child = proc::spawn_piped(bin, args, opts);
  if (!child.valid()) {
    err = "Failed to spawn codex app-server";
    return false;
  }

  auto live = std::make_shared<LiveCodex>();
  live->session_id = meta.session_id;
  live->mode = meta.mode;
  live->child = child;

  send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", "initialize"}, {"params", build_initialize_params()}});
  // Pitfall #17: MUST send initialized notification.
  send_rpc(*live, json{{"jsonrpc", "2.0"}, {"method", "initialized"}});

  json policy = build_thread_policy(meta.mode);
  if (!meta.resume_cursor.empty() && meta.resume_cursor.contains("threadId")) {
    std::string tid = meta.resume_cursor["threadId"].get<std::string>();
    live->thread_id = tid;
    if (meta.resume_cursor.value("archived", false)) {
      send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", "thread/unarchive"}, {"params", {{"threadId", tid}}}});
    }
    policy["threadId"] = tid;
    send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", "thread/resume"}, {"params", policy}});
  } else {
    policy["cwd"] = meta.cwd;
    send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", "thread/start"}, {"params", policy}});
  }

  live->reader = std::thread([this, live]() { read_loop(live); });
  std::lock_guard<std::mutex> lk(mu_);
  live_[meta.session_id] = live;
  return true;
}

void CodexAppServerAdapter::read_loop(std::shared_ptr<LiveCodex> live) {
  RawLineSplitter splitter;
  char buf[8192];
  while (!live->stop.load()) {
    ssize_t n = ::read(live->child.stdout_fd, buf, sizeof(buf));
    if (n <= 0) break;
    for (const auto& line : splitter.push(std::string_view(buf, static_cast<size_t>(n)))) {
      if (line.empty()) continue;
      json msg = json::parse(line, nullptr, false);
      if (msg.is_discarded() || !msg.is_object()) continue;

      if (msg.contains("result") && msg["result"].is_object()) {
        const auto& res = msg["result"];
        if (res.contains("thread") && res["thread"].is_object() && res["thread"].contains("id")) {
          live->thread_id = res["thread"]["id"].get<std::string>();
          journal_.update_resume_cursor(live->session_id, json{{"threadId", live->thread_id}});
        }
        continue;
      }

      std::string method = msg.value("method", "");
      const auto& params = msg.value("params", json::object());
      if (method == "item/agentMessage/delta") {
        std::string delta = params.value("delta", "");
        if (!delta.empty()) journal_.emit_live_delta(live->session_id, params.value("itemId", "msg"), delta, false);
      } else if (method == "item/completed") {
        const auto& item = params.value("item", json::object());
        if (item.value("type", "") == "agentMessage") {
          journal_.append_item(live->session_id, item.value("id", "codex_" + generate_uuid_v4().substr(0, 8)), json{
              {"role", "assistant"},
              {"blocks", json::array({json{{"type", "text"}, {"text", item.value("text", "")}}})},
          });
        }
      } else if (method == "turn/completed") {
        live->compacting = false;
        std::string status = params.value("turn", json::object()).value("status", "completed");
        std::string outcome = (status == "failed") ? "failed" : "success";
        journal_.append_item(live->session_id, "turn_" + generate_uuid_v4().substr(0, 8), json{
            {"kind", "turn"},
            {"state", "completed"},
            {"outcome", outcome},
        });
        journal_.update_session_state(live->session_id, "idle");
      } else if (method == "item/tool/requestUserInput") {
        // Pitfall #21: Batch split questions until all are answered.
        std::string req_id = "codex_q_" + generate_uuid_v4().substr(0, 8);
        PendingUserInputBatch batch;
        batch.rpc_id = msg.value("id", json(nullptr));
        if (params.contains("questions") && params["questions"].is_array()) {
          for (const auto& q : params["questions"]) {
            if (q.is_object() && q.contains("id")) {
              batch.expected_question_ids.push_back(q["id"].get<std::string>());
            }
          }
        }
        {
          std::lock_guard<std::mutex> lk(live->write_mu);
          live->pending_inputs[req_id] = batch;
        }
        journal_.append_item(live->session_id, req_id, json{
            {"kind", "question"},
            {"requestId", req_id},
            {"params", params},
            {"resolution", {{"state", "pending"}}},
        });
        journal_.update_session_state(live->session_id, "waiting_input");
      }
    }
  }
}

bool CodexAppServerAdapter::send_turn(const std::string& session_id,
                                      const std::string& text,
                                      bool steer,
                                      std::string& err) {
  std::shared_ptr<LiveCodex> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) {
      err = "Codex session not running";
      return false;
    }
    live = it->second;
  }
  journal_.update_session_state(session_id, "working");
  std::string method = (steer && !live->compacting) ? "turn/steer" : "turn/start";
  return send_rpc(*live, json{
      {"jsonrpc", "2.0"},
      {"id", live->next_rpc_id++},
      {"method", method},
      {"params",
       {
           {"threadId", live->thread_id},
           {"input", json::array({json{{"type", "text"}, {"text", text}}})},
       }},
  });
}

bool CodexAppServerAdapter::revert_before_turn(const std::string& session_id,
                                               const std::string& before_turn_id) {
  std::shared_ptr<LiveCodex> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) return false;
    live = it->second;
  }
  return send_rpc(*live, build_revert_request(live->next_rpc_id++, live->thread_id, before_turn_id));
}

bool CodexAppServerAdapter::respond_user_input(const std::string& session_id,
                                               const std::string& request_id,
                                               const std::string& question_id,
                                               const std::string& answer) {
  std::shared_ptr<LiveCodex> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) return false;
    live = it->second;
  }
  json rpc_id;
  json answers_obj = json::object();
  bool ready = false;
  {
    std::lock_guard<std::mutex> lk(live->write_mu);
    auto bit = live->pending_inputs.find(request_id);
    if (bit == live->pending_inputs.end()) return false;
    bit->second.answers[question_id] = answer;
    if (bit->second.answers.size() >= bit->second.expected_question_ids.size()) {
      rpc_id = bit->second.rpc_id;
      for (const auto& [k, v] : bit->second.answers) {
        answers_obj[k] = json{{"answers", json::array({v})}};
      }
      live->pending_inputs.erase(bit);
      ready = true;
    }
  }
  if (!ready) return true;
  journal_.update_session_state(session_id, "working");
  return send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", rpc_id}, {"result", {{"answers", answers_obj}}}});
}

bool CodexAppServerAdapter::cancel_turn(const std::string& session_id) {
  std::shared_ptr<LiveCodex> live;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = live_.find(session_id);
    if (it == live_.end()) return false;
    live = it->second;
  }
  return send_rpc(*live, json{{"jsonrpc", "2.0"}, {"id", live->next_rpc_id++}, {"method", "turn/interrupt"}, {"params", {{"threadId", live->thread_id}}}});
}

void CodexAppServerAdapter::stop_session(const std::string& session_id) {
  std::shared_ptr<LiveCodex> live;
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

void CodexAppServerAdapter::stop_all() {
  std::vector<std::string> ids;
  {
    std::lock_guard<std::mutex> lk(mu_);
    for (const auto& [id, _] : live_) ids.push_back(id);
  }
  for (const auto& id : ids) stop_session(id);
}

}  // namespace sunshine::agents
