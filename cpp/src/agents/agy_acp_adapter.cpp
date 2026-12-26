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
      "acp",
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

  json params{{"cwd", cwd}, {"mcpServers", json::array()}};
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

bool AgyAcpAdapter::start_session(const SessionMeta& meta, const std::string& system_prompt,
                                  std::string& err) {
  auto bin = agent_executable("agy");
  if (bin.empty()) {
    err = "agy CLI not found in PATH";
    return false;
  }
  stop_session(meta.session_id);
  const auto root = fs::join_path(fs::home_dir(), ".gemini");
  const auto rel = "sunshine-slots/" + meta.session_id;
  const auto slot = fs::join_path(root, rel);
  if (!fs::ensure_dir(slot, 0700) || !fs::is_trusted_private_dir(slot)) {
    err = "Unable to prepare private agy session directory";
    return false;
  }
  prepare_slot_symlinks(fs::join_path(root, "antigravity-cli"), slot);
  prepare_slot_symlinks(root, slot);

  proc::ExecOptions opts;
  opts.cwd = meta.cwd;
  set_session_environment(opts, profile_dir_, meta.session_id, meta.worktree_id);
  opts.env_override["AGY_CLI_DISABLE_AUTO_UPDATE"] = "true";
  auto args = build_launch_args(root, rel);
  if (meta.mode == "full-access") args.push_back("--dangerously-skip-permissions");
  auto live = std::make_shared<LiveAgy>(meta, journal_, dock_);
  auto& process = live->process;
  if (!process.start(bin, args, opts,
                     [this, live](const json& frame) { receive(live, frame); },
                     [live](const auto& reason) { live->disconnected(reason); }, err)) return false;
  SessionStartup startup(live->process);

  auto call = [&](const std::string& method, const json& params, json& result) {
    if (process.call(rpc_message(process.next_id(), method, params), result, err) && result.is_object()) return true;
    err = "agy " + method + ": " + (err.empty() ? "Invalid reply" : err);
    return false;
  };
  json init, opened, result;
  if (!call("initialize", build_initialize_params(), init)) return false;
  bool resume = !string_field(meta.resume_cursor, "sessionId").empty();
  std::string method;
  auto params = build_session_request(resume, meta.cwd, system_prompt, meta.resume_cursor,
                                      meta.model, meta.effort, method);
  if (!call(method, params, opened)) return false;
  auto existing = string_field(params, "sessionId");
  live->acp_session_id = string_field(opened, "sessionId", existing);
  live->ready = true;
  if (live->acp_session_id.empty() || (!existing.empty() && existing != live->acp_session_id)) {
    err = "agy returned a missing or mismatched session ID";
    return false;
  }
  const auto& id = live->acp_session_id;
  auto models = opened.value("models", json::object());
  if (models.is_object() && models.contains("availableModels") && models["availableModels"].is_array()) {
    std::lock_guard lock(live->info_mu);
    for (const auto& model : models["availableModels"]) {
      auto key = string_field(model, "modelId");
      if (key.empty()) continue;
      live->models.push_back({{"id", key}, {"label", string_field(model, "name", key)},
                              {"isDefault", key == string_field(models, "currentModelId")},
                              {"efforts", json::array()}});
    }
  }
  auto model = string_field(params, "model", meta.model);
  if (!model.empty() && model != string_field(models, "currentModelId") &&
      !call("session/set_model", {{"sessionId", id}, {"modelId", model}}, result)) return false;
  auto effort = string_field(params, "thought_level", meta.effort);
  if (!effort.empty() &&
      !call("session/set_config_option", {{"sessionId", id}, {"configId", "thought_level"},
                                          {"value", effort}}, result)) return false;
  auto mode = meta.mode == "ask" || meta.mode == "full-access" ? "default" : meta.mode;
  auto current = string_field(opened.value("modes", json::object()), "currentModeId", "default");
  if (mode != current &&
      !call("session/set_mode", {{"sessionId", id}, {"modeId", mode}}, result)) return false;

  json cursor{{"auth", "agy-login"}, {"sessionId", id}, {"model", model}, {"thoughtLevel", effort}};
  if (meta.resume_cursor.contains("portableThrough")) cursor["portableThrough"] = meta.resume_cursor.at("portableThrough");
  if (!journal_.update_resume_cursor(meta.session_id, cursor)) {
    err = "Cannot save Antigravity session";
    return false;
  }
  return sessions_.add(live, startup, err);
}

void AgyAcpAdapter::receive(const std::shared_ptr<LiveAgy>& live, const json& frame) {
  const auto method = string_field(frame, "method");
  auto& process = live->process;
  if (method.empty()) {
    const int prompt = live->prompt_id;
    if (!prompt || !frame.contains("id") || frame["id"] != prompt) return;
    live->prompt_id = 0;
    if (frame.contains("error")) {
      live->finish("failure", provider_error(frame["error"]));
    } else {
      auto reason = string_field(frame.value("result", json::object()), "stopReason");
      if (reason == "cancelled" || reason == "canceled" || live->cancelling) {
        live->finish("cancellation");
      } else if (reason == "end_turn" && live->received_content) {
        live->finish("success");
      } else {
        live->finish("failure", reason == "end_turn" ? "agy returned no response" : "agy stopped: " + reason);
      }
    }
    live->received_content = false;
    live->message_id.clear();
    return;
  }
  const auto& params = frame.value("params", json::object());
  const auto session_id = string_field(params, "sessionId");
  if (live->ready && !session_id.empty() && !live->acp_session_id.empty() && session_id != live->acp_session_id) return;
  if (method == "session/update") {
    const auto& update = params.value("update", json::object());
    auto type = string_field(update, "sessionUpdate");
    if (type == "available_commands_update") {
      std::lock_guard lock(live->info_mu);
      live->commands = json::array();
      for (auto cmd : update.at("availableCommands")) {
        if (string_field(cmd, "name").empty() || cmd["name"] == "logout") continue;
        cmd["kind"] = "command";
        live->commands.push_back(cmd);
      }
    }
    if (!live->prompt_id) return;
    if (type == "agent_message_chunk" || type == "agent_message") {
      auto text = string_field(update.value("content", json::object()), "text");
      if (text.empty()) return;
      live->received_content = true;
      if (live->message_id.empty()) live->message_id = "agy_" + generate_uuid_v4();
      if (type == "agent_message_chunk") live->delta(live->message_id, text);
      else {
        live->flush(live->message_id, text);
        live->message_id.clear();
      }
    } else if (type == "tool_call" || type == "tool_call_update") {
      auto call_id = string_field(update, "toolCallId");
      if (call_id.empty()) return;
      if (!live->message_id.empty()) {
        live->flush(live->message_id);
        live->message_id.clear();
      }
      auto key = "tool_" + call_id;
      auto body = journal_.get_item(live->session_id, key).value("body", json::object());
      body["kind"] = "tool-call";
      body["name"] = string_field(update, "title", string_field(body, "name", "Tool"));
      body["callId"] = call_id;
      auto status = string_field(update, "status");
      body["state"] = status == "completed" || status == "failed" ? status : "running";
      if (update.contains("rawInput")) body["input"] = update["rawInput"];
      journal_.append_item(live->session_id, key, body);
    }
    return;
  }
  if (!frame.contains("id")) return;
  const auto rpc_id = frame["id"];
  if (method == "elicitation/create") {
    auto respond = [weak = std::weak_ptr(live), rpc_id](const json& result) {
      auto session = weak.lock();
      return session && session->process.send({{"jsonrpc", "2.0"}, {"id", rpc_id}, {"result", result}});
    };
    if (!live->prompt_id || !live->ask_form(params, respond)) respond({{"action", "cancel"}});
    return;
  }
  if (method != "session/request_permission") {
    process.send({{"jsonrpc", "2.0"}, {"id", rpc_id},
                  {"error", {{"code", -32601}, {"message", "Unsupported ACP client method"}}}});
    return;
  }
  auto tool = params.value("toolCall", json::object());
  auto tool_id = string_field(params, "toolCallId", string_field(tool, "toolCallId"));
  const bool question = tool_id.starts_with("interaction_");
  json options = json::array();
  std::string auto_choice;
  for (const auto& opt : params.at("options")) {
    auto id = string_field(opt, "optionId");
    if (id.empty()) continue;
    auto intent = string_field(opt, "kind");
    if (intent == "allow_once") auto_choice = id;
    options.push_back(prompt_option(id, string_field(opt, "name", id), "", intent));
  }
  auto reply = [weak = std::weak_ptr(live), rpc_id, options](const json& answer) {
    auto session = weak.lock();
    if (!session) return false;
    auto selected = string_field(answer, "selectedOptionId");
    if (answer.contains("answers") && answer["answers"].is_array() && answer["answers"].size() == 1) {
      auto keys = answer["answers"][0].value("optionIds", json::array());
      if (keys.size() == 1) selected = keys.at(0).get<std::string>();
    }
    json outcome{{"outcome", "cancelled"}};
    if (!answer.value("cancelled", false)) {
      if (std::none_of(options.begin(), options.end(), [&](const json& o) { return o["id"] == selected; })) return false;
      outcome = {{"outcome", "selected"}, {"optionId", selected}};
    }
    return session->process.send({{"jsonrpc", "2.0"}, {"id", rpc_id}, {"result", {{"outcome", outcome}}}});
  };
  if (!auto_choice.empty() && should_auto_approve(live->mode, tool_id)) {
    reply({{"selectedOptionId", auto_choice}});
    return;
  }
  auto title = string_field(tool, "title", question ? "Question" : "Tool permission");
  live->ask("agy_perm_" + generate_uuid_v4(),
            {{"kind", question ? "question" : "approval"}, {"question", title}, {"title", title},
             {"toolCallId", tool_id}, {"options", options}}, params, reply);
}

bool AgyAcpAdapter::send_prompt(const std::string& sid, const std::string& text, const json& images,
                                std::string& err) {
  auto live = sessions_.get(sid);
  if (!live || !live->process.alive()) {
    err = "Antigravity session not running";
    return false;
  }
  json blocks = images;
  if (!text.empty()) blocks.push_back({{"type", "text"}, {"text", text}});
  int id = live->process.next_id();
  int previous = 0;
  if (!live->prompt_id.compare_exchange_strong(previous, id)) {
    err = "Antigravity session already has an active prompt";
    return false;
  }
  if (live->process.send(rpc_message(id, "session/prompt", {{"sessionId", live->acp_session_id},
                                                            {"prompt", blocks}}))) return true;
  live->prompt_id = 0;
  err = "Could not send prompt to agy";
  return false;
}

bool AgyAcpAdapter::cancel_turn(const std::string& sid) {
  auto live = sessions_.get(sid);
  if (!live || !live->prompt_id) return false;
  live->cancelling = true;
  if (live->process.send({{"jsonrpc", "2.0"}, {"method", "session/cancel"},
                          {"params", {{"sessionId", live->acp_session_id}}}})) return true;
  live->cancelling = false;
  return false;
}

void AgyAcpAdapter::stop_session(const std::string& sid) {
  sessions_.stop(sid);
  dock_.drop_session_prompts(sid);
}

void AgyAcpAdapter::stop_all() { sessions_.stop_all(); }

}  // namespace sunshine::agents
