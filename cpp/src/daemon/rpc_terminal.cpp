#include "daemon/rpc_terminal.hpp"
#include "agents/agent_hook_server.hpp"

#include "agents/harness_process.hpp"
#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"
#include "pty/pty_host.hpp"
#include "pty/terminal_multiplex.hpp"
#include "pty/terminal_selector.hpp"

#include <cstdlib>
#include <span>

namespace sunshine::daemon {
namespace {

json err_json(const std::string& code, const std::string& msg) {
  return json{{"error", {{"code", code}, {"message", msg}}}};
}

std::string strip_id_prefix(const std::string& sel) {
  return (sel.rfind("id:", 0) == 0) ? sel.substr(3) : sel;
}

std::optional<json> unwrap_pty(const std::optional<json>& res) {
  if (!res || !res->is_object()) return std::nullopt;
  if (!res->value("ok", false)) return std::nullopt;
  if (!res->contains("result")) return json::object();
  return (*res)["result"];
}

std::string encode_b64(const std::vector<uint8_t>& bytes) {
  return crypto::base64_encode(std::span<const uint8_t>(bytes.data(), bytes.size()));
}

std::string agent_command(const std::string& launch_agent) {
  if (launch_agent == "antigravity" || launch_agent == "agy") return "agy";
  if (launch_agent == "claude") return "claude";
  if (launch_agent == "codex") return "codex";
  return "";
}

}  // namespace

RpcTerminal::RpcTerminal(pty::PtyClient& pty,
                         agents::AgentHookServer& hooks,
                         storage::SettingsStore& settings,
                         storage::CatalogStore& catalog,
                         storage::SessionStore& session,
                         storage::LayoutStore& layout,
                         RpcSubscriptionTable& subs)
    : pty_(pty), hooks_(hooks), settings_(settings), catalog_(catalog), session_(session), layout_(layout), subs_(subs) {
  pty_.set_event_callback([this](const json& ev) { handle_pty_event(ev); });
}

std::set<std::string> RpcTerminal::list_live_pty_ids_if_running() {
  std::set<std::string> ids;
  if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) {
    return ids;
  }
  if (!pty_.ensure_connected(1500)) return ids;
  auto res = unwrap_pty(pty_.request("list", json{{"includeExited", false}}, 3000));
  if (!res || !res->contains("sessions") || !(*res)["sessions"].is_array()) return ids;
  for (const auto& s : (*res)["sessions"]) {
    if (s.value("isAlive", false)) {
      std::string pty_id = s.value("ptyId", "");
      if (!pty_id.empty()) ids.insert(pty_id);
    }
  }
  return ids;
}

void RpcTerminal::kill_pty(const std::string& pty_id) {
  if (pty_id.empty()) return;
  if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) return;
  if (!pty_.ensure_connected(3000)) return;
  (void)pty_.request("kill", json{{"ptyId", pty_id}}, 5000);
}

std::string RpcTerminal::spawn_for_pane(const std::string& ws_id,
                                        const std::string& tab_id,
                                        const std::string& leaf_id,
                                        const std::string& launch_agent) {
  json params = json{
      {"worktreeId", ws_id},
      {"tabId", tab_id},
      {"paneKey", tab_id + ":" + leaf_id},
  };
  auto saved = layout_.pane_resume(ws_id, tab_id + ":" + leaf_id);
  if (saved.is_object()) {
    const auto& session = saved.at("session");
    auto cwd = catalog_.resolve_worktree_path("id:" + ws_id);
    auto executable = proc::find_executable_in_path("codex");
    auto id = session.value("id", "");
    if (executable.empty() || !cwd || *cwd != session.value("cwd", "") || id.size() != 36 ||
        id.front() == '-' || id.find_first_not_of("0123456789abcdefABCDEF-") != id.npos) return "";
    params["cwd"] = *cwd;
    auto created = create_terminal(params, executable, json::array({"resume", id}));
    return created.value("ptyId", "");
  }
  std::string cmd = agent_command(launch_agent);
  if (!cmd.empty()) params["command"] = cmd;
  json created = create_terminal(params);
  if (created.contains("error")) return "";
  return created.value("ptyId", created.value("handle", ""));
}

bool RpcTerminal::has_terminal(const std::string& handle) {
  const auto list = list_terminals(json::object());
  for (const auto& row : list.at("terminals")) {
    if (row.at("handle") == handle) return true;
  }
  return false;
}

json RpcTerminal::list_terminals(const json& params) {
  if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) {
    return json{{"terminals", json::array()}};
  }
  if (!pty_.ensure_connected(3000)) {
    return json{{"terminals", json::array()}};
  }
  std::string raw_wt = params.value("worktree", params.value("worktreeId", ""));
  std::string stripped_wt = strip_id_prefix(raw_wt);
  json req{{"includeExited", params.value("includeExited", false)}};
  if (!stripped_wt.empty()) req["worktreeId"] = stripped_wt;

  auto res = unwrap_pty(pty_.request("list", req, 5000));
  if (!res || !res->contains("sessions") || !(*res)["sessions"].is_array()) {
    return json{{"terminals", json::array()}};
  }
  json out = json::array();
  for (json s : (*res)["sessions"]) {
    std::string pty_id = s.value("ptyId", "");
    s["handle"] = pty_id;
    s["executionHostId"] = "local";
    std::string wt = s.value("worktreeId", "");
    if (!wt.empty()) {
      if (auto p = catalog_.resolve_worktree_path("id:" + wt)) {
        s["worktreePath"] = *p;
      }
    }
    std::string pane_key = s.value("paneKey", "");
    if (auto pos = pane_key.find(':'); pos != std::string::npos && pos + 1 < pane_key.size()) {
      s["leafId"] = pane_key.substr(pos + 1);
    }
    out.push_back(std::move(s));
  }
  return json{{"terminals", out}};
}

json RpcTerminal::launch_agent(const json& p) {
  using agents::string_field;
  auto agent = string_field(p, "agent");
  if (agent == "agy") agent = "antigravity";
  if (agent == "claude-code") agent = "claude";
  auto name = agent_command(agent);
  if (name.empty()) return err_json("unsupported", "Choose Claude Code, Codex or Antigravity");
  auto program = agents::agent_executable(name);
  if (program.empty()) return err_json("agent_launch_surface_unavailable", "Install " + name + " first");
  auto workspace = catalog_.find_worktree(string_field(p, "worktree", string_field(p, "worktreeId")));
  if (!workspace) return err_json("not_found", "Select an existing workspace for this terminal");
  auto ws = string_field(*workspace, "id");
  auto cwd = string_field(*workspace, "path");
  if (ws.empty() || !fs::is_directory(cwd) || string_field(p, "cwd", cwd) != cwd) {
    return err_json("invalid_argument", "Launch from the workspace directory");
  }

  auto options = p.value("options", json::object());
  if (!options.is_object()) return err_json("invalid_argument", "Invalid terminal options");
  auto model = string_field(options, "model", string_field(p, "model"));
  auto effort = string_field(options, "effort", string_field(p, "effort"));
  auto mode = string_field(options, "permissionMode", string_field(p, "mode"));
  auto prompt = p.value("prompt", "");
  for (const auto* value : {&model, &effort, &prompt}) {
    if (value->find('\0') != std::string::npos) return err_json("invalid_argument", "Invalid argument");
  }
  if ((!model.empty() && model.front() == '-') || (!effort.empty() && effort.front() == '-')) {
    return err_json("invalid_argument", "Invalid model or effort");
  }
  if ((!mode.empty() && mode != "ask") || string_field(options, "interactionMode", "default") != "default") {
    return err_json("unsupported", "Select this mode in the interactive agent");
  }
  std::vector<std::string> args;
  if (!model.empty()) args.insert(args.end(), {"--model", model});
  if (!effort.empty()) {
    if (agent == "codex") args.insert(args.end(), {"-c", "model_reasoning_effort=" + json(effort).dump()});
    else args.insert(args.end(), {"--effort", effort});
  }
  if (mode == "ask" && agent == "codex") {
    args.insert(args.end(), {"--sandbox", "read-only", "--ask-for-approval", "on-request"});
  } else if (mode == "ask" && agent == "claude") {
    args.insert(args.end(), {"--permission-mode", "default"});
  } else if (mode == "ask") {
    return err_json("unsupported", "Select this permission mode in Antigravity");
  }
  if (!prompt.empty()) args.insert(args.end(), {agent == "antigravity" ? "--prompt-interactive" : "--", prompt});

  auto pane = string_field(p, "paneKey", generate_uuid_v4() + ":" + generate_uuid_v4());
  auto colon = pane.find(':');
  if (colon == std::string::npos || colon == 0 || colon + 1 == pane.size() ||
      pane.find(':', colon + 1) != std::string::npos || pane.find('\0') != std::string::npos) {
    return err_json("invalid_argument", "Invalid terminal pane");
  }
  auto tab = pane.substr(0, colon);
  auto leaf = pane.substr(colon + 1);
  auto placement = p.value("placement", json::object());
  auto group = string_field(placement, "groupId");
  auto anchor = string_field(placement, "afterTabId");
  std::string selected, anchored;
  int index = -1;
  auto snapshot = layout_.snapshot();
  for (const auto& entry : snapshot.at("workspaces")) {
    if (entry.at("key") != ws) continue;
    for (const auto& row : entry.at("layout").at("groups")) {
      auto gid = string_field(row, "id");
      if (gid == group) selected = gid;
      int i = 0;
      for (const auto& id : row.at("tabIds")) {
        if (id == tab) return err_json("tab_exists", "Terminal tab already exists");
        if (id == anchor) {
          anchored = gid;
          index = i + 1;
        }
        ++i;
      }
    }
  }
  if (selected.empty()) selected = anchored;
  json create{{"type", "createTerminalTab"}, {"workspace", ws}, {"tabId", tab}, {"leafId", leaf},
              {"groupId", selected}, {"creation", {{"launchAgent", agent}}}};
  if (index >= 0 && anchored == selected) create["index"] = index;
  auto result = create_terminal({{"worktreeId", ws}, {"tabId", tab}, {"leafId", leaf}, {"cwd", cwd},
                                 {"windowTabCreate", create}}, program, args);
  if (result.contains("error")) return result;
  auto op = p.at("clientOperationId");
  auto actual = result.at("terminal").at("groupId");
  json receipt{{"operationId", op}, {"launchId", op}, {"worktreeId", ws}, {"placement", {{"groupId", actual}}},
               {"outcome", {{"kind", "terminal"}, {"handle", result.at("handle")}, {"paneKey", pane}}},
               {"receipt", {{"mode", "terminal"}, {"preferred", "terminal"}, {"reason", "requested"},
                            {"detail", "Opened the agent in a terminal."}}}};
  if (!group.empty() && actual != group) {
    receipt["placement"]["fallback"] = anchored.empty() ? "active-group" : "anchor-group";
  }
  if (p.contains("prompt")) {
    receipt["prompt"] = {{"delivery", "submit"}, {"outcome", prompt.empty() ? "not-delivered" : "handed-to-terminal"}};
  }
  return receipt;
}

json RpcTerminal::create_terminal(const json& params, const std::string& program, const json& args) {
  if (!pty_.ensure_connected(5000)) {
    return err_json("pty_unavailable", "Unable to connect to persistent PTY host");
  }
  std::string raw_wt = params.value("worktree", params.value("worktreeId", ""));
  std::string worktree_id = strip_id_prefix(raw_wt);
  std::string cwd = params.value("cwd", "");
  if (cwd.empty() && !raw_wt.empty()) {
    if (auto p = catalog_.resolve_worktree_path(raw_wt)) cwd = *p;
  }
  if (cwd.empty()) cwd = fs::home_dir();

  std::string pty_id = params.value("ptyId", params.value("handle", "pty_" + generate_uuid_v4()));
  std::string pane_key = params.value("paneKey", "");
  std::string tab_id = params.value("tabId", "");
  auto leaf = params.value("leafId", "");
  const bool place = !params.contains("windowTabCreate") && !params.contains("paneKey") &&
                     !tab_id.empty() && !leaf.empty() && !worktree_id.empty();
  const bool attach = params.contains("windowTabCreate") || place;
  auto tab = place ? json{{"type", "createTerminalTab"}, {"workspace", worktree_id},
                          {"tabId", tab_id}, {"leafId", leaf}}
                   : params.value("windowTabCreate", json::object());
  if (pane_key.empty() && !tab_id.empty() && !leaf.empty()) pane_key = tab_id + ":" + leaf;
  if (attach) {
    if (!tab.is_object() || tab.value("type", "") != "createTerminalTab" || tab.contains("initial") ||
        tab.contains("command") || worktree_id.empty() || !catalog_.find_worktree("id:" + worktree_id) ||
        tab.value("workspace", "") != worktree_id || tab_id.empty() || tab.value("tabId", "") != tab_id ||
        leaf.empty() || tab.value("leafId", "") != leaf) {
      return err_json("invalid_argument", "The terminal must match its workspace, tab and pane");
    }
    pane_key = tab_id + ":" + leaf;
  }

  json env = params.value("env", json::object());
  if (!env.is_object()) env = json::object();
  env["TERM_PROGRAM"] = std::string(brand::kTermProgram);
  env["SUNSHINE_TERMINAL_HANDLE"] = pty_id;
  env["ORCA_TERMINAL_HANDLE"] = pty_id;
  if (!pane_key.empty()) {
    env["SUNSHINE_PANE_KEY"] = pane_key;
    env["ORCA_PANE_KEY"] = pane_key;
  }
  if (!worktree_id.empty()) {
    env["SUNSHINE_WORKTREE_ID"] = worktree_id;
    env["ORCA_WORKTREE_ID"] = worktree_id;
  }

  json create_params{
      {"ptyId", pty_id},
      {"worktreeId", worktree_id},
      {"paneKey", pane_key},
      {"tabId", tab_id},
      {"cwd", cwd},
      {"cols", params.value("cols", 120)},
      {"rows", params.value("rows", 36)},
      {"env", env},
  };
  auto config = settings_.get_settings(false).at("settings");
  const auto experiments = config.value("desktopExperiments", json::object());
  if (!worktree_id.empty() && !pane_key.empty() && experiments.is_object() &&
      experiments.value("agentHibernation", false) && config.value("agentStatusHooksEnabled", true)) {
    create_params["trackIdleCodex"] = true;
  }
  if (params.contains("title") && params["title"].is_string()) {
    create_params["title"] = params["title"];
  }
  if (program.empty()) {
    auto shell = settings_.get_desktop_shell();
    if (!shell.is_object()) return err_json("invalid_argument", "Choose an executable shell on this computer.");
    auto custom = shell.value("path", "");
    if (!custom.empty()) {
      create_params["shellPath"] = custom;
      create_params["env"]["SHELL"] = custom;
      if (shell.contains("args") && shell["args"].is_array()) create_params["shellArgs"] = shell["args"];
    }
  }
  if (!program.empty()) {
    create_params["shellPath"] = program;
    create_params["shellArgs"] = args;
  } else if (params.contains("command") && params["command"].is_string() &&
      !params["command"].get<std::string>().empty()) {
    create_params["command"] = params["command"];
  } else if (params.contains("launchAgent") && params["launchAgent"].is_string()) {
    std::string cmd = agent_command(params["launchAgent"].get<std::string>());
    if (!cmd.empty()) create_params["command"] = cmd;
  }
  if (params.contains("envToDelete") && params["envToDelete"].is_array()) {
    create_params["envToDelete"] = params["envToDelete"];
  }
  if (params.contains("startupCommandDelivery") && params["startupCommandDelivery"].is_string()) {
    create_params["startupCommandDelivery"] = params["startupCommandDelivery"];
  }

  auto raw_res = pty_.request("create", create_params, 10000);
  auto r = unwrap_pty(raw_res);
  if (!r) {
    std::string msg = "Failed to create terminal session";
    if (raw_res && raw_res->contains("error") && (*raw_res)["error"].is_string()) {
      msg = (*raw_res)["error"].get<std::string>();
    }
    return err_json("pty_create_failed", msg);
  }
  if (attach) {
    std::string error;
    try {
      auto created = layout_.apply(tab, error, pty_id);
      if (!error.empty() || !created.value("ok", false)) {
        kill_pty(pty_id);
        return err_json("layout_apply_failed", error.empty() ? created.value("message", "Cannot attach terminal") : error);
      }
      (*r)["groupId"] = created.at("result").at("groupId");
    } catch (...) {
      kill_pty(pty_id);
      throw;
    }
    (*r)["leafId"] = leaf;
    (*r)["tabId"] = tab_id;
    (*r)["paneKey"] = pane_key;
  }
  if (!leaf.empty()) (*r)["leafId"] = leaf;
  (*r)["handle"] = pty_id;
  (*r)["executionHostId"] = "local";
  if (!worktree_id.empty()) (*r)["worktreePath"] = cwd;
  return json{
      {"ok", true},
      {"handle", pty_id},
      {"ptyId", pty_id},
      {"terminal", *r},
  };
}

json RpcTerminal::stop_terminal(const std::string& handle) {
  if (handle.empty()) return json{{"ok", true}, {"stopped", 0}, {"stoppedPtyIds", json::array()}};
  if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) {
    return json{{"ok", false}, {"stopped", 0}, {"stoppedPtyIds", json::array()}};
  }
  if (!pty_.ensure_connected(3000)) {
    return json{{"ok", false}, {"stopped", 0}, {"stoppedPtyIds", json::array()}};
  }
  auto r = unwrap_pty(pty_.request("kill", json{{"ptyId", handle}}, 5000));
  bool stopped = r && r->value("stopped", false);
  json ids = json::array();
  if (stopped) ids.push_back(handle);
  return json{{"ok", true}, {"stopped", stopped ? 1 : 0}, {"stoppedPtyIds", ids}};
}

json RpcTerminal::dispatch(const std::string& method,
                           const json& params,
                           const RpcContext& ctx,
                           bool& handled) {
  handled = true;

  if (method == "agentStatus.hibernate") {
    if (ctx.is_mobile || !ctx.conn_id || ctx.caller.kind != "desktop") {
      return err_json("invalid_argument", "Local desktop required");
    }
    return {{"hibernated", hibernate_terminal(params, ctx.conn_id)}};
  }
  if (method == "terminal.multiplex") {
    std::lock_guard<std::mutex> lk(mu_);
    // Contract: max 1 terminal.multiplex per /local-ws connection (runtime_busy).
    if (mux_by_conn_.count(ctx.conn_id)) {
      return err_json("runtime_busy", "Only one terminal.multiplex stream is allowed per connection");
    }
    std::string sid = params.value("subscriptionId", "mux_" + generate_uuid_v4().substr(0, 8));
    MultiplexConn mc;
    mc.conn_id = ctx.conn_id;
    mc.mobile = ctx.is_mobile;
    mc.sub_id = sid;
    mc.emit_event = ctx.emit_event;
    mc.send_binary = ctx.send_binary;
    mux_by_conn_[ctx.conn_id] = std::move(mc);
    if (ctx.emit_event) {
      ctx.emit_event(sid, json{{"type", "ready"}});
    }
    subs_.add(ctx.conn_id, sid, [this, cid = ctx.conn_id]() { drop_conn(cid); });
    return json{{"subscriptionId", sid}, {"ready", true}};
  }

  if (method == "terminal.list") return list_terminals(params);
  if (method == "terminal.create") return create_terminal(params);
  if (method == "terminal.send" || method == "terminal.paste" || method == "terminal.read") {
    return terminal_io(method, params, ctx.cancel_flag);
  }
  if (method == "terminal.stopExact" || method == "terminal.closePane" || method == "terminal.stop") {
    std::vector<std::string> targets;
    if (params.contains("expectedPtyIds") && params["expectedPtyIds"].is_array()) {
      for (const auto& item : params["expectedPtyIds"]) {
        if (item.is_string() && !item.get<std::string>().empty()) {
          targets.push_back(item.get<std::string>());
        }
      }
    }
    if (targets.empty()) {
      std::string single = pty::terminal_selector(params);
      if (!single.empty()) targets.push_back(single);
    }
    if (targets.empty()) return json{{"ok", true}, {"stopped", 0}, {"stoppedPtyIds", json::array()}};
    int stopped = 0;
    json stopped_ids = json::array();
    if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) {
      return json{{"ok", true}, {"stopped", 0}, {"stoppedPtyIds", stopped_ids}};
    }
    if (!pty_.ensure_connected(3000)) {
      return json{{"ok", false}, {"stopped", 0}, {"stoppedPtyIds", stopped_ids}};
    }
    for (const auto& id : targets) {
      auto r = unwrap_pty(pty_.request("kill", json{{"ptyId", id}, {"incarnationId", params.value("expectedIncarnationId", "")}}, 5000));
      if (r && r->value("stopped", false)) {
        ++stopped;
        stopped_ids.push_back(id);
      }
    }
    return json{{"ok", true}, {"stopped", stopped}, {"stoppedPtyIds", stopped_ids}};
  }
  if (method == "terminal.subscribe") {
    std::string sid = params.value("subscriptionId", "tsub_" + generate_uuid_v4().substr(0, 8));
    uint64_t tid = 0;
    {
      std::lock_guard<std::mutex> lk(mu_);
      tid = next_sub_++;
      term_subs_[tid] = {sid, ctx.emit_event};
    }
    subs_.add(ctx.conn_id, sid, [this, tid]() {
      std::lock_guard<std::mutex> lk(mu_);
      term_subs_.erase(tid);
    });
    return json{{"subscriptionId", sid}, {"terminals", list_terminals(params)["terminals"]}};
  }
  if (method == "terminal.inspectProcess") {
    std::string handle = pty::terminal_selector(params);
    if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) {
      return json{{"alive", false}, {"isAlive", false}};
    }
    if (!pty_.ensure_connected(3000)) return json{{"alive", false}, {"isAlive", false}};
    auto r = unwrap_pty(pty_.request("inspectProcess", json{{"ptyId", handle}, {"incarnationId", params.value("expectedIncarnationId", "")}}, 5000));
    if (!r) return json{{"alive", false}, {"isAlive", false}};
    (*r)["alive"] = r->value("isAlive", false);
    auto process = *r;
    process["process"] = *r;
    return process;
  }
  if (method == "terminal.restoreFit") {
    return json{{"ok", true}, {"restored", true}};
  }
  if (method == "terminal.getAutoRestoreFit") {
    std::lock_guard<std::mutex> lk(mu_);
    return json{{"ms", auto_restore_fit_ms_ ? json(*auto_restore_fit_ms_) : json(nullptr)}};
  }
  if (method == "terminal.setAutoRestoreFit") {
    std::lock_guard<std::mutex> lk(mu_);
    if (!params.contains("ms") || params["ms"].is_null()) {
      auto_restore_fit_ms_.reset();
    } else if (params["ms"].is_number()) {
      auto_restore_fit_ms_ = params["ms"].get<int64_t>();
    }
    return json{{"ms", auto_restore_fit_ms_ ? json(*auto_restore_fit_ms_) : json(nullptr)}};
  }
  if (method == "terminal.setViewerColors") {
    if (pty_.is_connected()) {
      json colors = params.contains("colors") && params["colors"].is_object() ? params["colors"] : params;
      (void)pty_.request("setViewerColors", colors, 3000);
    }
    return json{{"ok", true}, {"applied", true}};
  }
  if (method == "terminal.getDisplayMode") return json{{"displayMode", "normal"}};
  if (method == "terminal.search") return json{{"matches", json::array()}};

  // UI-side terminal layout/convenience acks.
  if (method == "terminal.clear" || method == "terminal.clearPaneTitle" ||
      method == "terminal.copySelection" || method == "terminal.copySessionId" ||
      method == "terminal.equalizePaneSizes" || method == "terminal.expandPane" ||
      method == "terminal.focusNextPane" || method == "terminal.focusPreviousPane" ||
      method == "terminal.selectAll" || method == "terminal.setDisplayMode" ||
      method == "terminal.setTitle" || method == "terminal.splitDown" ||
      method == "terminal.splitRight" || method == "terminal.switchInputSource" ||
      method == "terminal.toggleNativeChat") {
    return json{{"ok", true}};
  }

  handled = false;
  return json{};
}

void RpcTerminal::handle_binary_frame(uint64_t conn_id, const std::vector<uint8_t>& bytes) {
  auto frame = pty::decode_terminal_frame(bytes);
  if (!frame) return;

  std::string handle;
  std::string sub_id;
  EventSink emit;
  BinarySink send_bin;
  if (frame->opcode == pty::TerminalOpcode::Subscribe) {
    std::string payload(frame->payload.begin(), frame->payload.end());
    json p = json::parse(payload, nullptr, false);
    uint32_t wire_id = frame->stream_id;
    int vp_cols = 0;
    int vp_rows = 0;
    if (!p.is_discarded() && p.is_object()) {
      if (wire_id == 0 && p.contains("streamId") && p["streamId"].is_number_unsigned()) {
        wire_id = p["streamId"].get<uint32_t>();
      }
      handle = p.value("terminal", p.value("handle", p.value("sessionId", "")));
      if (p.contains("viewport") && p["viewport"].is_object()) {
        vp_cols = p["viewport"].value("cols", 0);
        vp_rows = p["viewport"].value("rows", 0);
      }
    }
    bool invalid = false;
    {
      std::lock_guard<std::mutex> lk(mu_);
      auto it = mux_by_conn_.find(conn_id);
      if (it == mux_by_conn_.end()) return;
      auto& mc = it->second;
      sub_id = mc.sub_id;
      emit = mc.emit_event;
      send_bin = mc.send_binary;
      if (wire_id == 0 || handle.empty() || mc.stream_to_handle.count(wire_id)) {
        invalid = true;
      } else {
        mc.stream_to_handle[wire_id] = handle;
        mc.handle_to_stream[handle].insert(wire_id);
      }
    }
    if (invalid) {
      if (send_bin) {
        send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::Error, wire_id, 0, "Invalid or duplicate streamId"));
      }
      return;
    }
    auto rollback = [&]() {
      std::lock_guard<std::mutex> lk(mu_);
      auto it = mux_by_conn_.find(conn_id);
      if (it != mux_by_conn_.end()) {
        it->second.stream_to_handle.erase(wire_id);
        auto hit = it->second.handle_to_stream.find(handle);
        if (hit != it->second.handle_to_stream.end()) {
          hit->second.erase(wire_id);
          if (hit->second.empty()) it->second.handle_to_stream.erase(hit);
        }
      }
    };
    if (!pty_.ensure_connected(3000)) {
      rollback();
      if (send_bin) {
        send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::Error, wire_id, 0, "PTY host unavailable"));
      }
      return;
    }
    if (vp_cols > 0 && vp_rows > 0) {
      (void)pty_.request("resize", json{{"ptyId", handle}, {"cols", vp_cols}, {"rows", vp_rows}}, 3000);
    }
    auto att = unwrap_pty(pty_.request("subscribe", json{{"ptyId", handle}}, 3000));
    if (!att) {
      rollback();
      if (send_bin) {
        send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::Error, wire_id, 0, "Terminal not found"));
      }
      return;
    }
    auto snap = unwrap_pty(pty_.request("snapshot", json{{"ptyId", handle}}, 3000));
    if (emit) emit(sub_id, json{{"type", "subscribed"}, {"streamId", wire_id}, {"handle", handle}});
    if (snap && send_bin) {
      send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::SnapshotStart, wire_id, 0, ""));
      std::string b64 = snap->value("dataB64", "");
      if (!b64.empty()) {
        if (auto raw = crypto::base64_decode(b64); raw && !raw->empty()) {
          send_bin(pty::encode_terminal_frame(pty::TerminalOpcode::SnapshotChunk, wire_id, 0, *raw));
        }
      }
      send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::SnapshotEnd, wire_id, 0, ""));
    }
    return;
  }

  bool emit_unsub = false;
  bool should_unsub_host = false;
  uint32_t err_stream_id = frame->stream_id;
  bool send_invalid_id = false;
  bool send_not_attached = false;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = mux_by_conn_.find(conn_id);
    if (it == mux_by_conn_.end()) return;
    auto& mc = it->second;
    sub_id = mc.sub_id;
    emit = mc.emit_event;
    send_bin = mc.send_binary;

    if (frame->opcode == pty::TerminalOpcode::Unsubscribe) {
      if (frame->stream_id == 0) {
        send_invalid_id = true;
      } else {
        auto hit = mc.stream_to_handle.find(frame->stream_id);
        if (hit != mc.stream_to_handle.end()) {
          handle = hit->second;
          auto sit = mc.handle_to_stream.find(handle);
          if (sit != mc.handle_to_stream.end()) {
            sit->second.erase(frame->stream_id);
            if (sit->second.empty()) mc.handle_to_stream.erase(sit);
          }
          mc.stream_to_handle.erase(hit);
          bool any_left = false;
          for (const auto& [_, other] : mux_by_conn_) {
            if (other.handle_to_stream.count(handle)) {
              any_left = true;
              break;
            }
          }
          should_unsub_host = !any_left;
        }
        emit_unsub = true;
      }
    } else if (frame->stream_id == 0) {
      send_invalid_id = true;
    } else {
      auto hit = mc.stream_to_handle.find(frame->stream_id);
      if (hit == mc.stream_to_handle.end()) {
        send_not_attached = true;
      } else {
        handle = hit->second;
      }
    }
  }
  if (send_invalid_id) {
    if (send_bin) {
      send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::Error, 0, 0, "Invalid streamId"));
    }
    return;
  }
  if (emit_unsub) {
    if (should_unsub_host && !handle.empty() && pty_.is_connected()) {
      (void)pty_.request("unsubscribe", json{{"ptyId", handle}}, 2000);
    }
    if (emit) emit(sub_id, json{{"type", "end"}, {"streamId", err_stream_id}});
    return;
  }
  if (send_not_attached) {
    if (send_bin) {
      send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::Error, err_stream_id, 0, "Stream not attached"));
    }
    return;
  }

  if (handle.empty()) return;
  if (frame->opcode == pty::TerminalOpcode::Input) {
    if (pty_.is_connected()) {
      (void)pty_.request("write", json{{"ptyId", handle}, {"dataB64", encode_b64(frame->payload)}}, 3000);
    }
    if (send_bin) {
      send_bin(pty::encode_terminal_frame_str(pty::TerminalOpcode::InputAck, frame->stream_id, frame->seq, ""));
    }
  } else if (frame->opcode == pty::TerminalOpcode::Resize) {
    std::string payload(frame->payload.begin(), frame->payload.end());
    json p = json::parse(payload, nullptr, false);
    if (!p.is_discarded() && pty_.is_connected()) {
      (void)pty_.request("resize", json{{"ptyId", handle}, {"cols", p.value("cols", 80)}, {"rows", p.value("rows", 24)}}, 3000);
    }
  }
}

void RpcTerminal::handle_pty_event(const json& ev) {
  std::string type = ev.value("event", ev.value("type", ""));
  std::string handle = ev.value("ptyId", ev.value("sessionId", ev.value("handle", "")));
  if (type == "programStatus") {
    hooks_.publish_activity("osc:" + ev.value("incarnationId", ""), ev.at("row"));
    return;
  }
  if (type == "programSnapshot") {
    hooks_.restore_terminal_activity(ev.at("rows"));
    return;
  }
  if (type == "output" || type == "data") {
    std::vector<uint8_t> raw;
    if (ev.contains("dataB64") && ev["dataB64"].is_string()) {
      if (auto decoded = crypto::base64_decode(ev["dataB64"].get<std::string>())) {
        raw = std::move(*decoded);
      }
    } else if (ev.contains("data") && ev["data"].is_string()) {
      const std::string& d = ev["data"].get_ref<const std::string&>();
      raw.assign(d.begin(), d.end());
    }
    if (raw.empty()) return;
    std::vector<std::pair<BinarySink, std::vector<uint8_t>>> sends;
    {
      std::lock_guard<std::mutex> lk(mu_);
      for (auto& [_, mc] : mux_by_conn_) {
        auto it = mc.handle_to_stream.find(handle);
        if (it == mc.handle_to_stream.end()) continue;
        uint64_t seq = ++mc.stream_seq[handle];
        if (!mc.send_binary) continue;
        for (uint32_t sid : it->second) {
          sends.push_back({mc.send_binary, pty::encode_terminal_frame(pty::TerminalOpcode::Output, sid, seq, raw)});
        }
      }
    }
    for (auto& [sink, frame] : sends) sink(frame);
  } else if (type == "exit") {
    std::vector<std::tuple<EventSink, std::string, uint32_t>> ends;
    {
      std::lock_guard<std::mutex> lk(mu_);
      for (auto& [_, mc] : mux_by_conn_) {
        auto it = mc.handle_to_stream.find(handle);
        if (it == mc.handle_to_stream.end()) continue;
        for (uint32_t sid : it->second) {
          if (mc.emit_event) ends.push_back({mc.emit_event, mc.sub_id, sid});
          mc.stream_to_handle.erase(sid);
        }
        mc.handle_to_stream.erase(it);
      }
    }
    for (auto& [emit, sid, stream_id] : ends) {
      emit(sid, json{{"type", "end"}, {"streamId", stream_id}, {"handle", handle}});
    }
  }
}

void RpcTerminal::drop_conn(uint64_t conn_id) {
  std::lock_guard<std::mutex> lk(mu_);
  mux_by_conn_.erase(conn_id);
}

}  // namespace sunshine::daemon
