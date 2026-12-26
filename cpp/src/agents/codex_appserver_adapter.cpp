#include "agents/codex_appserver_adapter.hpp"
#include "agents/launch_environment.hpp"
#include "agents/model_catalog.hpp"
#include "agents/provider_retry.hpp"
#include "agents/tool_journal.hpp"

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
        {"approvalsReviewer", "auto_review"},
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
  std::string code = string_field(error_obj, "code");
  if (code != "activeTurnNotSteerable" &&
      error_obj.value("message", "").find("activeTurnNotSteerable") == std::string::npos) {
    return false;
  }
  const auto& data = error_obj.value("data", json::object());
  return data.value("turnKind", error_obj.value("turnKind", "")) == "compact";
}

bool CodexAppServerAdapter::start_session(const SessionMeta& meta, std::string& err,
                                          proc::ExecOptions opts) {
  auto bin = agent_executable("codex", opts.env_override.at("PATH"));
  if (bin.empty()) {
    err = "codex CLI not found in PATH";
    return false;
  }
  stop_session(meta.session_id);
  opts.cwd = meta.cwd;
  if (meta.resume_cursor.value("realHome", false)) {
    for (auto key : {"CODEX_HOME", "ORCA_CODEX_HOME"}) {
      opts.env_override.erase(key);
      opts.env_unset.emplace_back(key);
    }
  }
  set_session_environment(opts, profile_dir_, meta.session_id, meta.worktree_id);
  auto live = std::make_shared<LiveCodex>(meta, journal_, dock_);
  live->model = meta.model;
  live->skills.home = launch_variable(opts, "CODEX_HOME");
  auto& process = live->process;
  if (!process.start(bin, build_launch_args({"sunshine-tui"}), opts,
                     [this, live](const json& frame) { receive(live, frame); },
                     [live](const auto& reason) {
                       live->turn_ready.notify_all();
                       live->disconnected(reason);
                     }, err)) return false;
  SessionStartup startup(live->process);

  json result;
  auto call = [&](const std::string& method, const json& params) {
    return process.call(rpc_message(process.next_id(), method, params), result, err);
  };
  auto fail = [&](std::string message) {
    err = "codex: " + message;
    return false;
  };
  if (!call("initialize", build_initialize_params())) return fail(err);
  if (!process.send({{"jsonrpc", "2.0"}, {"method", "initialized"}})) return fail("initialize failed");
  auto policy = build_thread_policy(meta.mode);
  policy["cwd"] = meta.cwd;
  auto thread = string_field(meta.resume_cursor, "threadId");
  auto parent = string_field(meta.resume_cursor, "forkThreadId");
  if (!parent.empty()) {
    policy["threadId"] = parent;
    policy["lastTurnId"] = meta.resume_cursor.at("lastTurnId");
    policy["excludeTurns"] = true;
    policy["threadSource"] = "user";
    if (!meta.model.empty()) policy["model"] = meta.model;
    if (!call("thread/fork", policy)) return fail(err);
  } else if (!thread.empty()) {
    policy["threadId"] = thread;
    policy["excludeTurns"] = true;
    if (!call("thread/resume", policy)) {
      if (err.find("archived") != std::string::npos && err.find(thread) != std::string::npos) {
        if (!call("thread/unarchive", {{"threadId", thread}})) return fail(err);
      } else if (should_retry_thread_error(err)) {
        std::this_thread::sleep_for(std::chrono::milliseconds(250));
      } else {
        return fail(err);
      }
      if (!call("thread/resume", policy)) return fail(err);
    }
  } else {
    policy["threadSource"] = "user";
    policy["historyMode"] = "paginated";
    if (!meta.model.empty()) policy["model"] = meta.model;
    if (!meta.system_prompt.empty()) policy["developerInstructions"] = meta.system_prompt;
    if (!call("thread/start", policy)) return fail(err);
  }
  live->thread_id = string_field(result.value("thread", json::object()), "id");
  if (live->thread_id.empty() || (!thread.empty() && thread != live->thread_id) || parent == live->thread_id) {
    return fail("App server returned a missing or mismatched thread ID");
  }
  if (!parent.empty()) {
    auto source = string_field(result.at("thread"), "forkedFromId");
    if (!source.empty() && source != parent) return fail("Codex copied a different source thread");
    json page;
    auto request = rpc_message(process.next_id(), "thread/turns/list",
        {{"threadId", live->thread_id}, {"sortDirection", "desc"}, {"limit", 1}, {"itemsView", "summary"}});
    if (!process.call(request, page, err)) return fail(err);
    if (!page.contains("data") || !page.at("data").is_array() || page.at("data").size() != 1 ||
        string_field(page.at("data").front(), "id") != string_field(meta.resume_cursor, "lastTurnId")) {
      return fail("Codex could not confirm the selected fork boundary");
    }
  }
  if (live->model.empty()) live->model = string_field(result, "model");
  auto sandbox = string_field(result.value("sandbox", json::object()), "type");
  if (policy["sandbox"] == "read-only" && !sandbox.empty() && sandbox != "readOnly") {
    return fail("App server did not apply the requested read-only sandbox");
  }
  json cursor{{"threadId", live->thread_id}};
  const auto path = string_field(result.at("thread"), "path");
  if (!path.empty()) cursor["transcriptPath"] = path;
  if (auto home = launch_variable(opts, "CODEX_HOME"); !home.empty()) {
    cursor["codexHome"] = home;
  }
  if (meta.resume_cursor.value("realHome", false)) cursor["realHome"] = true;
  if (!journal_.update_resume_cursor(meta.session_id, cursor)) return fail("Cannot save Codex thread");
  live->ready = true;
  live->catalog_id = process.next_id();
  process.send(rpc_message(live->catalog_id, "model/list", json::object()));
  return sessions_.add(live, startup, err);
}

void CodexAppServerAdapter::receive(const std::shared_ptr<LiveCodex>& live, const json& frame) {
  if (!live->ready) return;
  auto method = string_field(frame, "method");
  auto id = frame.value("id", json(nullptr));
  auto& process = live->process;
  const auto& sid = live->session_id;
  auto params = frame.value("params", json::object());
  if (method == "skills/changed") {
    live->skills.invalidate();
    return;
  }
  if (!params.is_object()) return;
  if (string_field(params, "threadId", live->thread_id) != live->thread_id) return;
  if (method.empty() && id == live->catalog_id.load()) {
    auto result = frame.value("result", json::object());
    if (!result.is_object() || !result.contains("data") || !result["data"].is_array()) return;
    std::lock_guard lock(live->info_mu);
    live->models = codex_model_options(result["data"]);
    return;
  }

  std::unique_lock lock(live->turn_mu);
  auto note_turn = [&](const std::string& turn) {
    if (turn.empty() || !live->turn_id.empty()) return;
    live->turn_id = turn;
    journal_.identify_turn(sid, turn);
    live->turn_ready.notify_all();
    if (live->cancelling && !live->interrupt_id) {
      live->interrupt_id = process.next_id();
      process.send(rpc_message(live->interrupt_id, "turn/interrupt",
                               {{"threadId", live->thread_id}, {"turnId", turn}}));
    }
  };
  auto finish = [&](const std::string& outcome, const std::string& error = "") {
    live->turn_id.clear();
    live->last_error.clear();
    live->start_id = live->compact_id = live->interrupt_id = 0;
    live->streamed_items.clear();
    live->command_output.clear();
    live->turn_ready.notify_all();
    lock.unlock();
    live->finish(outcome, error);
  };
  if (method.empty()) {
    if (id == live->start_id && live->start_id) {
      if (frame.contains("error")) return finish("failure", provider_error(frame["error"]));
      if (id == live->compact_id) return;
      auto result = frame.value("result", json::object());
      auto turn = string_field(result.value("turn", json::object()), "id");
      if (turn.empty()) return finish("failure", "Codex did not return a turn ID");
      note_turn(turn);
    } else if (frame.contains("error") &&
               live->interrupt_id && id == live->interrupt_id) {
      live->cancelling = false;
      live->interrupt_id = 0;
      journal_.append_item(sid, "status_" + generate_uuid_v4(), {{"kind", "status"}, {"tone", "error"},
                                                                 {"text", provider_error(frame["error"])}});
    }
    return;
  }
  if (!live->start_id) return;
  if (method == "turn/started") {
    note_turn(string_field(params.value("turn", json::object()), "id"));
    return;
  }
  // thread/resume can replay the previous turn's usage after the next turn/start write.
  if (live->turn_id.empty()) return;
  if (method == "turn/completed") {
    const auto& turn = params.at("turn");
    if (string_field(turn, "id") != live->turn_id) return;
    const auto status = string_field(turn, "status");
    if (status == "interrupted" || status == "cancelled") return finish("cancellation");
    if (status == "completed") return finish("success");
    auto error = string_field(turn.value("error", json::object()), "message", live->last_error);
    return finish("failure", error.empty() ? "Codex turn failed" : error);
  }
  auto turn_id = string_field(params, "turnId");
  if (!turn_id.empty() && turn_id != live->turn_id) return;
  if (method == "error") {
    auto error = params.value("error", json(nullptr));
    if (params.contains("willRetry") && params.at("willRetry") == true) {
      return live->retry(codex_retry_activity(error));
    }
    live->clear_retry();
    live->last_error = provider_error(error);
    return;
  }
  if (method.starts_with("item/")) live->clear_retry();
  auto key_for = [&](const std::string& item_id) {
    auto& key = live->streamed_items[item_id];
    if (key.empty()) key = "codex_" + generate_uuid_v4();
    return key;
  };
  if (method == "item/commandExecution/outputDelta") {
    const auto item_id = string_field(params, "itemId");
    const auto delta = string_field(params, "delta");
    if (item_id.empty() || delta.empty()) return;
    auto it = live->streamed_items.find(item_id);
    if (it == live->streamed_items.end()) return;
    auto& output = live->command_output[item_id];
    output.text += delta;
    auto now = now_epoch_ms();
    if (now - output.published < 100 || (output.published && output.text.size() > kToolPreviewBytes)) return;
    auto body = journal_.get_item(sid, it->second).value("body", json::object());
    if (string_field(body, "kind") != "tool-call" || string_field(body, "state") != "running") return;
    body["output"] = tool_payload(output.text);
    limit_running_output(body);
    journal_.append_item(sid, it->second, body);
    output.published = now;
    return;
  }
  if (method == "item/agentMessage/delta") {
    live->delta(key_for(string_field(params, "itemId")), string_field(params, "delta"));
    return;
  }
  if (method == "item/started" || method == "item/completed") {
    const auto& item = params.at("item");
    auto type = string_field(item, "type");
    auto key = key_for(string_field(item, "id"));
    const bool done = method == "item/completed";
    if (type == "agentMessage" && done) {
      live->flush(key, string_field(item, "text"));
    } else if (type == "contextCompaction") {
      live->compacting = !done;
      journal_.update_session_state(sid, done ? "working" : "compacting");
    } else if (type == "commandExecution" || type == "fileChange" ||
               type == "mcpToolCall" || type == "dynamicToolCall") {
      auto call_id = string_field(item, "id");
      if (call_id.empty()) return;
      json previous = json::object();
      if (done) {
        previous = journal_.get_item(sid, key).value("body", json::object());
        auto output = live->command_output.extract(call_id);
        if (!output.empty()) previous["output"] = tool_payload(std::move(output.mapped().text));
      }
      journal_.append_item(sid, key, codex_tool_body(item, previous, done));
    }
    return;
  }
  if (id.is_null()) return;
  lock.unlock();
  auto respond = [weak = std::weak_ptr(live), id](const json& value) {
    auto session = weak.lock();
    return session && session->process.send({{"jsonrpc", "2.0"}, {"id", id}, {"result", value}});
  };
  if (method == "item/tool/requestUserInput") {
    auto questions = question_choices(params.at("questions"), false);
    if (questions.empty()) {
      respond({{"answers", json::object()}});
      return;
    }
    auto key = "codex_q_" + generate_uuid_v4();
    json body{{"kind", "question"}, {"question", questions[0]["question"]},
              {"questions", questions}, {"options", questions[0]["options"]}};
    live->ask(key, body, params, [respond, questions](const json& reply) {
      json values = json::object(), answers = json::object();
      if (reply.value("cancelled", false)) return respond({{"answers", answers}});
      if (reply.contains("answers") && reply["answers"].is_object()) {
        for (const auto& question : questions) {
          const auto& qid = question["id"].get_ref<const std::string&>();
          auto answer = string_field(reply.at("answers"), qid);
          if (answer.empty()) return false;
          values[qid] = json::array({answer});
        }
      } else if (!decode_answers(reply, questions, values, false)) {
        return false;
      }
      for (const auto& [key, value] : values.items()) answers[key] = {{"answers", value}};
      return respond({{"answers", answers}});
    });
  } else if (method == "item/commandExecution/requestApproval" ||
             method == "item/fileChange/requestApproval" || method == "item/permissions/requestApproval") {
    bool permissions = method == "item/permissions/requestApproval";
    auto options = json::array({prompt_option("accept", "Allow once", "", "allow_once"),
                                prompt_option("acceptForSession", "Allow for session", "", "allow_always"),
                                prompt_option("decline", "Decline", "", "reject_once"),
                                prompt_option("cancel", "Cancel")});
    if (params.contains("availableDecisions") && params["availableDecisions"].is_array()) {
      const auto& allowed = params["availableDecisions"];
      json filtered = json::array();
      for (const auto& option : options) {
        if (std::find(allowed.begin(), allowed.end(), option["id"]) != allowed.end()) filtered.push_back(option);
      }
      options = std::move(filtered);
    }
    auto title = string_field(params, "command", permissions ? "Grant permissions" : "Apply file changes");
    auto detail = string_field(params, "reason");
    if (permissions && params.contains("permissions")) detail += "\n" + params["permissions"].dump(2);
    live->ask("codex_perm_" + generate_uuid_v4(),
              {{"kind", "approval"}, {"title", title}, {"toolName", method},
               {"detail", detail}, {"options", options}}, params,
              [respond, options, permissions, params](const json& answer) {
      auto selected = string_field(answer, "selectedOptionId");
      if (answer.value("cancelled", false)) selected = "cancel";
      if (selected == "allow") selected = "accept";
      if (selected == "deny") selected = "decline";
      if (std::none_of(options.begin(), options.end(), [&](const json& o) { return o["id"] == selected; })) return false;
      if (permissions) {
        bool allow = selected == "accept" || selected == "acceptForSession";
        return respond({{"permissions", allow ? params.at("permissions") : json::object()},
                        {"scope", selected == "acceptForSession" ? "session" : "turn"}});
      }
      return respond({{"decision", selected}});
    });
  } else if (method == "mcpServer/elicitation/request") {
    if (!live->ask_form(params, respond)) respond({{"action", "decline"}});
  } else {
    process.send({{"jsonrpc", "2.0"}, {"id", id},
                  {"error", {{"code", -32601}, {"message", "Unsupported Codex client method"}}}});
  }
}

bool CodexAppServerAdapter::compact(const std::string& sid, std::string& err) {
  auto live = sessions_.get(sid);
  if (!live || !live->process.alive()) {
    err = "Codex session not running";
    return false;
  }
  std::lock_guard lock(live->turn_mu);
  if (live->start_id) {
    err = "A Codex turn is already in progress";
    return false;
  }
  live->compacting = true;
  live->start_id = live->compact_id = live->process.next_id();
  if (live->process.send(rpc_message(live->start_id, "thread/compact/start", {{"threadId", live->thread_id}}))) {
    return true;
  }
  live->start_id = live->compact_id = 0;
  live->compacting = false;
  err = "Could not request compaction from Codex";
  return false;
}

bool CodexAppServerAdapter::await_steerable_turn(const std::string& sid) {
  auto live = sessions_.get(sid);
  if (!live) return false;
  std::unique_lock lock(live->turn_mu);
  auto start = live->start_id;
  if (!start || live->cancelling || live->compacting) return false;
  live->turn_ready.wait_for(lock, std::chrono::seconds(2), [&] {
    return !live->turn_id.empty() || live->start_id != start || !live->process.alive();
  });
  return live->process.alive() && live->start_id == start && !live->turn_id.empty() &&
         !live->cancelling && !live->compacting;
}

json CodexAppServerAdapter::skill_commands(const SessionMeta& meta, const std::atomic<bool>* cancel) {
  auto live = sessions_.get(meta.session_id);
  if (!live || !live->ready || !live->process.alive()) return nullptr;
  return live->skills.read(live->process, meta.cwd, cancel);
}

bool CodexAppServerAdapter::send_turn(const SessionMeta& turn, const json& body,
                                       const std::string& request_id, bool steer, std::string& err) {
  auto live = sessions_.get(turn.session_id);
  if (!live || !live->process.alive()) {
    err = "Codex session not running";
    return false;
  }
  json input = json::array();
  for (const auto& block : body.at("blocks")) {
    if (block.at("type") == "image-ref") {
      input.push_back({{"type", "localImage"}, {"path", block.at("path")}});
    } else if (auto text = string_field(block, "text"); !text.empty()) {
      input.push_back({{"type", "text"}, {"text", std::move(text)}, {"text_elements", json::array()}});
    }
  }
  if (body.contains("skills") && body["skills"].is_array() && !body["skills"].empty()) {
    append_codex_skills(input, body, live->skills.read(live->process, turn.cwd));
  }
  json params{{"threadId", live->thread_id}, {"clientUserMessageId", request_id}, {"input", std::move(input)}};
  std::unique_lock lock(live->turn_mu);
  int id = live->process.next_id();
  if (steer) {
    if (live->turn_id.empty() || live->compacting || live->cancelling) {
      err = "The Codex turn cannot accept steering right now";
      return false;
    }
    auto expected = live->turn_id;
    params["expectedTurnId"] = expected;
    lock.unlock();
    json result;
    if (!live->process.call(rpc_message(id, "turn/steer", params), result, err)) return false;
    if (string_field(result, "turnId") == expected) return true;
    err = "Codex did not confirm the active turn for steering";
    return false;
  }
  if (live->start_id) {
    err = "A Codex turn is already in progress";
    return false;
  }
  const auto& model = turn.model.empty() ? live->model : turn.model;
  if (!model.empty()) {
    params["model"] = model;
    json settings{{"model", model}, {"developer_instructions", nullptr},
                  {"reasoning_effort", turn.effort.empty() ? json(nullptr) : json(turn.effort)}};
    params["collaborationMode"] = {{"mode", turn.planning ? "plan" : "default"},
                                   {"settings", std::move(settings)}};
  }
  if (!turn.effort.empty()) params["effort"] = turn.effort;
  live->start_id = id;
  if (live->process.send(rpc_message(id, "turn/start", params))) return true;
  live->start_id = 0;
  err = "Could not send turn to Codex";
  return false;
}

bool CodexAppServerAdapter::cancel_turn(const std::string& sid) {
  auto live = sessions_.get(sid);
  if (!live) return false;
  std::lock_guard lock(live->turn_mu);
  if (!live->start_id) return false;
  if (live->cancelling.exchange(true) || live->turn_id.empty()) return true;
  live->interrupt_id = live->process.next_id();
  if (live->process.send(rpc_message(live->interrupt_id, "turn/interrupt",
                                    {{"threadId", live->thread_id}, {"turnId", live->turn_id}}))) return true;
  live->cancelling = false;
  live->interrupt_id = 0;
  return false;
}

bool CodexAppServerAdapter::revert_before_turn(const std::string& sid, const std::string& before,
                                               std::string& err) {
  auto live = sessions_.get(sid);
  if (!live || before.empty()) {
    err = "Missing Codex session or turn ID";
    return false;
  }
  json result;
  auto request = build_revert_request(live->process.next_id(), live->thread_id, before);
  if (!live->process.call(request, result, err)) return false;
  if (!result.contains("thread") || string_field(result.at("thread"), "id") != live->thread_id) {
    err = "Codex did not confirm the rewind for this thread";
    return false;
  }
  return true;
}

void CodexAppServerAdapter::stop_session(const std::string& sid) {
  sessions_.stop(sid);
  dock_.drop_session_prompts(sid);
}

void CodexAppServerAdapter::stop_all() { sessions_.stop_all(); }

}  // namespace sunshine::agents
