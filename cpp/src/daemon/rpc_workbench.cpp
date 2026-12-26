#include "agents/launch_environment.hpp"
#include "daemon/rpc_workbench.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"
#include "common/utf_hash.hpp"

#include <algorithm>
#include <dirent.h>
#include <set>
#include <sys/resource.h>
#include <unistd.h>

namespace sunshine::daemon {
namespace {

json err_json(const std::string& code, const std::string& msg) {
  return json{{"error", {{"code", code}, {"message", msg}}}};
}

void project_terminal_tabs(json& tabs, const json& workspace) {
  if (!tabs.is_array()) tabs = json::array();
  for (const auto& tab : workspace.at("tabs")) {
    if (!tab.contains("terminal") || !tab.at("terminal").is_object()) continue;
    const auto& term = tab.at("terminal");
    const auto parent = tab.value("id", "");
    for (const auto& pane : term.at("panes")) {
      const auto leaf = pane.value("leafId", "");
      if (parent.empty() || leaf.empty()) continue;
      const std::string id = parent + "::" + leaf;
      json view = {{"type", "terminal"}, {"id", id}, {"parentTabId", parent}, {"leafId", leaf},
                   {"title", pane.value("title", term.value("defaultTitle", "Terminal"))},
                   {"customTitle", tab.value("customTitle", json(nullptr))}};
      if (pane.contains("ptyId")) view["ptyId"] = pane.at("ptyId");
      if (pane.contains("terminalHandle")) view["terminal"] = pane.at("terminalHandle");
      if (term.contains("launchAgent")) view["launchAgent"] = term.at("launchAgent");
      auto it = std::find_if(tabs.begin(), tabs.end(), [&](const auto& t) { return t.value("id", "") == id; });
      if (it == tabs.end()) tabs.push_back(std::move(view));
      else *it = std::move(view);
    }
  }
}

std::string cli_symlink_path() {
  return fs::join_path(fs::home_dir(), ".local/bin/sunshine");
}

}  // namespace

RpcWorkbench::RpcWorkbench(std::string profile_dir,
                           storage::CatalogStore& catalog,
                           storage::LayoutStore& layout,
                           storage::SessionStore& session,
                           storage::SettingsStore& settings,
                           storage::SecretVault& secrets,
                           net::MobileE2eeListener& mobile,
                           RpcSubscriptionTable& subs)
    : profile_dir_(std::move(profile_dir)),
      catalog_(catalog),
      layout_(layout),
      session_(session),
      settings_(settings),
      secrets_(secrets),
      mobile_(mobile),
      subs_(subs) {}

json RpcWorkbench::cli_install_status() const {
  std::string link = cli_symlink_path();
  std::string self_dir = proc::self_executable_dir();
  std::string cli_bin = fs::join_path(self_dir, "sunshine");
  bool installed = fs::is_executable(link);
  return json{
      {"state", installed ? "installed" : "not_installed"},
      {"platform",
#ifdef __APPLE__
       "darwin"
#else
       "linux"
#endif
      },
      {"commandName", "sunshine"},
      {"commandPath", link},
      {"launcherPath", cli_bin},
      {"path", link},
  };
}

json RpcWorkbench::cli_install() {
  std::string bin_dir = fs::join_path(fs::home_dir(), ".local/bin");
  fs::ensure_dir(bin_dir, 0755);
  std::string self_dir = proc::self_executable_dir();
  std::string cli_bin = fs::join_path(self_dir, "sunshine");
  std::string link = cli_symlink_path();
  ::unlink(link.c_str());
  if (fs::is_executable(cli_bin) && ::symlink(cli_bin.c_str(), link.c_str()) == 0) {
    return json{
        {"state", "installed"},
        {"platform",
#ifdef __APPLE__
         "darwin"
#else
         "linux"
#endif
        },
        {"commandName", "sunshine"},
        {"commandPath", link},
        {"launcherPath", cli_bin},
        {"path", link},
        {"target", cli_bin},
    };
  }
  return json{
      {"state", "not_installed"},
      {"platform",
#ifdef __APPLE__
       "darwin"
#else
       "linux"
#endif
      },
      {"commandName", "sunshine"},
      {"commandPath", link},
      {"launcherPath", cli_bin},
      {"path", link},
      {"error", "sunshine CLI binary not found beside daemon"},
  };
}

json RpcWorkbench::cli_uninstall() {
  std::string link = cli_symlink_path();
  ::unlink(link.c_str());
  std::string self_dir = proc::self_executable_dir();
  std::string cli_bin = fs::join_path(self_dir, "sunshine");
  return json{
      {"state", "not_installed"},
      {"platform",
#ifdef __APPLE__
       "darwin"
#else
       "linux"
#endif
      },
      {"commandName", "sunshine"},
      {"commandPath", link},
      {"launcherPath", cli_bin},
      {"path", link},
  };
}

json RpcWorkbench::dispatch(const std::string& method,
                            const json& params,
                            const RpcContext& ctx,
                            bool& handled) {
  handled = true;

  if (method == "status.get") {
    static const std::string kRuntimeId = generate_uuid_v4();
    char host_buf[256]{};
    std::string machine_name = (::gethostname(host_buf, sizeof(host_buf) - 1) == 0 && host_buf[0])
                                   ? std::string(host_buf)
                                   : "Sunshine";
    json cur_settings = settings_.get_settings(false);
    bool floating = cur_settings.value("settings", json::object()).value("floatingTerminalEnabled", false);
    return json{
        {"pid", static_cast<int64_t>(::getpid())},
        {"runtimeId", kRuntimeId},
        {"machineName", machine_name},
        {"profileDir", profile_dir_},
        {"appName", std::string(brand::kProductName)},
        {"app", json{{"running", true}, {"restarting", false}}},
        {"capabilities", json::array({"pairing.ticket-exchange.v1", "agent-session.structured.v1",
                                       "agentSession.create.tab-id.v1", "agentSession.create.message.v1",
                                       "agentSession.create.fork.v1", "agentSession.create.fork.original.v1",
                                       "agent-session.create-options.v1",
                                       "agent-session.question-answers.v1", "agent-session.prompt-cancel.v1",
                                       "agent-session.permission-modes.v1", "agent-session.queued-messages.v2",
                                       "agent-session.queued-message-edit.v1", "agent-session.queued-message-reorder.v1",
                                       "agent-session.queued-message-image-edit.v1",
                                       "agent-session.queued-message-skills-edit.v1",
                                       "agent-session.rewind.v1", "agent-session.rewind-recovery.v1"})},
        {"floatingWorkspaceEnabled", floating},
        {"platform",
#ifdef __APPLE__
         "darwin"
#else
         "linux"
#endif
        },
        {"runtime", "cpp20"},
    };
  }
  if (method == "app.forceReload") return json{{"ok", true}};
  if (method == "developerPermissions.getStatus") {
    return json::array({
        json{{"id", "notifications"}, {"state", "granted"}},
        json{{"id", "accessibility"}, {"state", "not_required"}},
    });
  }

  if (method == "cli.getInstallStatus") return cli_install_status();
  if (method == "cli.install") return cli_install();
  if (method == "cli.uninstall" || method == "cli.remove") return cli_uninstall();
  if (method == "cli.localAgentPaths") {
    auto search = agents::agent_search_path();
    auto probe = [&](const char* bin) {
      std::string p = agents::agent_executable(bin, search);
      if (p.empty()) return json{{"state", "missing"}};
      return json{{"state", "found"}, {"executablePath", p}};
    };
    return json{
        {"antigravity", probe("agy")},
        {"claude", probe("claude")},
        {"codex", probe("codex")},
    };
  }

  // Settings & keybindings (SettingsStore already wraps {"settings": s}).
  if (method == "settings.get") {
    return settings_.get_settings(ctx.is_mobile);
  }
  if (method == "settings.update") {
    if ((params.contains("desktopShell") || params.contains("nativeChatInheritShellEnvironment") ||
         params.contains("nativeChatShellEnvironmentVariables")) && (ctx.is_mobile || ctx.caller.kind != "desktop")) {
      return err_json("invalid_argument", "Changing the shell requires a local Unix desktop.");
    }
    std::string ec, em;
    json updated = settings_.update_settings(params, ctx.is_mobile, ec, em);
    if (!ec.empty()) return err_json(ec, em);
    return updated;
  }
  if (method == "settings.getAgentLaunch") return settings_.get_agent_launch();
  if (method == "settings.mutateAgentLaunch") return settings_.mutate_agent_launch(params);
  if (method == "settings.getTerminalQuickCommands") return settings_.get_quick_commands();
  if (method == "settings.updateTerminalQuickCommands") return settings_.update_quick_commands(params);
  if (method == "settings.subscribe") {
    std::string sid = params.value("subscriptionId", "sub_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    bool is_mob = ctx.is_mobile;
    uint64_t id = settings_.subscribe_settings([emit, sid, is_mob](const json& ev) {
      if (!emit) return;
      json s = ev.value("settings", json::object());
      emit(sid, json{{"type", "changed"}, {"settings", is_mob ? net::MobileE2eeListener::redact_settings_for_mobile(s) : s}});
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { settings_.unsubscribe_settings(id); });
    json initial = settings_.get_settings(ctx.is_mobile);
    if (emit) emit(sid, json{{"type", "ready"}, {"settings", initial.value("settings", json::object())}});
    return json{{"subscriptionId", sid}, {"settings", initial.value("settings", json::object())}};
  }

  if (method == "keybindings.get" || method == "keybindings.reload") return settings_.get_keybindings();
  if (method == "keybindings.ensureFile") return settings_.ensure_keybindings_file();
  if (method == "keybindings.setAction") {
    json bindings = params.contains("bindings") ? params["bindings"] : json(nullptr);
    return settings_.set_keybinding(params.value("actionId", params.value("id", "")), bindings);
  }
  if (method == "keybindings.openFile" || method == "keybindings.revealFile") {
    return json{{"ok", true}, {"path", settings_.keybindings_path()}};
  }
  if (method == "keybindings.subscribe") {
    std::string sid = params.value("subscriptionId", "kb_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = settings_.subscribe_keybindings([emit, sid](const json& kb) {
      if (emit) emit(sid, kb);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { settings_.unsubscribe_keybindings(id); });
    json initial = settings_.get_keybindings();
    initial["type"] = "ready";
    if (emit) emit(sid, initial);
    return initial;
  }

  // Repos & worktrees & workspaces (CatalogStore already returns {"repos":...}, {"repo":...}, {"worktrees":...}, {"worktree":...}).
  if (method == "repo.list") {
    return catalog_.list_repos(params.value("includeHidden", false));
  }
  if (method == "repo.add" || method == "repo.create") {
    std::string em;
    json r = catalog_.add_repo(params.value("path", ""), params.value("kind", ""), em);
    if (!em.empty()) return err_json("repo_add_failed", em);
    return r;
  }
  if (method == "repo.show") {
    auto r = catalog_.find_repo(params.value("repo", params.value("path", params.value("id", ""))));
    return r ? json{{"repo", *r}} : err_json("not_found", "Repo not found");
  }
  if (method == "repo.rm") return catalog_.remove_repo(params.value("repo", params.value("id", "")));
  if (method == "repo.update" || method == "repo.setHidden") {
    std::string em;
    json patch = params;
    if (method == "repo.setHidden") patch = json{{"hidden", params.value("hidden", true)}};
    json r = catalog_.update_repo(params.value("repo", params.value("id", "")), patch, em);
    if (!em.empty()) return err_json("repo_update_failed", em);
    return r;
  }
  if (method == "repo.hooks") {
    if (params.contains("settings")) return catalog_.write_repo_hooks(params.value("repo", ""), params["settings"]);
    return catalog_.read_repo_hooks(params.value("repo", ""));
  }
  if (method == "repo.sparsePresets") return catalog_.sparse_presets(params.value("repo", ""));
  if (method == "repo.saveSparsePreset") return catalog_.save_sparse_preset(params.value("repo", ""), params.value("preset", json::object()));
  if (method == "repo.removeSparsePreset") return catalog_.remove_sparse_preset(params.value("repo", ""), params.value("id", ""));
  if (method == "repo.defaultCreateParent") {
    std::string parent = fs::default_projects_dir();
    return json{{"parent", parent}, {"parentPath", parent}};
  }
  if (method == "repo.baseRefDefault") return json{{"defaultBaseRef", "main"}, {"baseRef", "main"}};
  if (method == "repo.searchRefs") return json{{"refs", json::array()}};
  if (method == "repo.clone") {
    std::string url = params.value("url", "");
    std::string dest = params.value("destination", params.value("path", ""));
    if (url.empty() || dest.empty()) return err_json("invalid_params", "url and destination required");
    auto r = proc::run_sync("git", {"clone", "--", url, dest}, {.timeout_ms = 120000});
    if (r.exit_code != 0) return err_json("clone_failed", trim(r.stderr_data));
    std::string em;
    return catalog_.add_repo(dest, "git", em);
  }

  if (method == "worktree.list") {
    return catalog_.list_worktrees(params.value("repo", ""), params.value("includeArchived", false));
  }
  if (method == "worktree.show") {
    auto w = catalog_.find_worktree(params.value("worktree", params.value("id", "")));
    return w ? json{{"worktree", *w}} : err_json("not_found", "Worktree not found");
  }
  if (method == "worktree.create" || method == "workspace.create") {
    std::string em;
    json w = catalog_.create_worktree(params, em);
    if (!em.empty()) return err_json("worktree_create_failed", em);
    if (method == "workspace.create" && w.contains("worktree")) {
      w["workspace"] = w["worktree"];
    }
    return w;
  }
  if (method == "worktree.set" || method == "workspace.rename") {
    std::string em;
    json p = params;
    if (method == "workspace.rename") p["displayName"] = params.value("name", params.value("displayName", ""));
    json w = catalog_.set_worktree(p, em);
    if (!em.empty()) return err_json("worktree_update_failed", em);
    return w;
  }
  if (method == "worktree.rm" || method == "workspace.delete") {
    std::string em;
    json res = catalog_.remove_worktree(params.value("worktree", params.value("id", "")),
                                        params.value("force", false),
                                        params.value("deleteBranch", false), em);
    if (!em.empty()) return err_json("worktree_remove_failed", em);
    return res;
  }
  if (method == "workspace.openBoard" || method == "workspace.selectByIndex") {
    return json{{"ok", true}};
  }

  if (method == "catalog.subscribe") {
    std::string sid = params.value("subscriptionId", "cat_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = catalog_.subscribe([emit, sid](const json& ev) {
      if (!emit) return;
      json payload = ev.is_object() ? ev : json::object();
      payload["type"] = "changed";
      emit(sid, payload);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { catalog_.unsubscribe(id); });
    json ready{
        {"type", "ready"},
        {"repos", catalog_.list_repos(true).value("repos", json::array())},
        {"worktrees", catalog_.list_worktrees("", true).value("worktrees", json::array())},
        {"folderWorkspaces", catalog_.list_folder_workspaces().value("folderWorkspaces", json::array())},
    };
    if (emit) emit(sid, ready);
    return ready;
  }

  // Layout
  if (method == "layout.apply") {
    std::string em;
    json res = layout_.apply(params, em);
    if (!em.empty()) return err_json("layout_apply_failed", em);
    return res;
  }
  if (method == "layout.reportView") {
    layout_.report_view(params, ctx.conn_id);
    return json{{"ok", true}};
  }
  if (method == "layout.subscribe") {
    std::string sid = params.value("subscriptionId", "lay_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = layout_.subscribe([emit, sid](const json& ev) {
      if (emit) emit(sid, ev);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { layout_.unsubscribe(id); });
    json initial = layout_.snapshot();
    initial["subscriptionId"] = sid;
    if (emit) emit(sid, initial);
    return initial;
  }

  // Session & tabs
  if (method == "session.get") return session_.get_session(ctx.conn_id);
  if (method == "session.set") {
    std::string ec, em;
    json r = session_.set_session(ctx.conn_id, params, ec, em);
    return ec.empty() ? r : err_json(ec, em);
  }
  if (method == "session.patch") {
    std::string ec, em;
    json r = session_.patch_session(ctx.conn_id, params, ec, em);
    return ec.empty() ? r : err_json(ec, em);
  }
  if (method == "session.patchEntries") {
    std::string ec, em;
    json r = session_.patch_entries(ctx.conn_id, params, ec, em);
    return ec.empty() ? r : err_json(ec, em);
  }
  if (method == "session.flush") return session_.flush();
  if (method == "session.listHostIds") return json::array({"local"});
  if (method == "session.tabs.list" || method == "session.tabs.listAll") {
    auto layouts = layout_.snapshot();
    if (method == "session.tabs.list") {
      auto id = params.value("worktree", params.value("worktreeId", ""));
      if (id.starts_with("id:")) id.erase(0, 3);
      auto result = session_.tabs_list(id);
      for (const auto& row : layouts.at("workspaces")) {
        if (row.at("key") == id) project_terminal_tabs(result["tabs"], row.at("layout"));
      }
      if (result["activeTabId"].is_null() && !result["tabs"].empty()) {
        result["activeTabId"] = result["tabs"][0]["id"];
      }
      return result;
    }
    auto result = session_.tabs_list_all();
    auto& by_id = result["workspaces"];
    for (const auto& row : layouts.at("workspaces")) {
      project_terminal_tabs(by_id[row.value("key", "")], row.at("layout"));
    }
    result["snapshots"] = json::array();
    for (auto& [id, tabs] : by_id.items()) {
      result["snapshots"].push_back({{"worktree", id}, {"tabs", tabs}});
    }
    return result;
  }
  if (method == "session.tabs.createTerminal") {
    std::string wt = params.value("worktree", params.value("worktreeId", ""));
    json tab = params.value("tab", json::object());
    if (!tab.contains("id")) tab["id"] = "tab_" + generate_uuid_v4().substr(0, 8);
    tab["type"] = "terminal";
    session_.upsert_tab(wt, tab);
    return json{{"ok", true}, {"tab", tab}};
  }
  if (method == "session.tabs.reopenClosed") {
    return session_.reopen_closed_tab(params.value("worktree", params.value("worktreeId", "")));
  }
  if (method == "session.readTerminalScrollback") {
    auto sb = session_.read_scrollback(params.value("worktree", ""), params.value("ref", ""));
    if (!sb) return err_json("terminal_scrollback_not_found", "terminal_scrollback_not_found: Terminal scrollback ref not found");
    return json{{"scrollback", *sb}};
  }

  // Pairing / mobile
  if (method.starts_with("pairing.pairedDesktop.")) {
    return err_json("phase1_surface_disabled", "Paired desktop relay is disabled in Sunshine Phase 1");
  }
  if (method == "pairing.listNetworkInterfaces") return mobile_.list_network_interfaces();
  if (method == "pairing.listDevices") return mobile_.list_devices();
  if (method == "pairing.getDirectEndpoints") return mobile_.get_direct_endpoints();
  if (method == "pairing.createOffer") {
    std::string em;
    json offer = mobile_.create_offer(params.value("address", ""), params.value("rotate", false), em);
    if (!em.empty()) return err_json("pairing_failed", em);
    return offer;
  }
  if (method == "pairing.revokeDevice") return mobile_.revoke_device(params.value("deviceId", ""));
  if (method == "pairing.setMobileAccess") {
    bool enabled = params.value("enabled", true);
    std::string ec, em;
    settings_.update_settings(json{{"mobileAccessEnabled", enabled}}, false, ec, em);
    if (enabled) {
      mobile_.start_on_address(params.value("address", "0.0.0.0"), em);
    } else {
      mobile_.stop();
    }
    return json{{"ok", true}, {"enabled", enabled}, {"endpoints", mobile_.get_direct_endpoints()}};
  }
  if (method == "pairing.subscribe") {
    std::string sid = params.value("subscriptionId", "pair_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = 0;
    mobile_.add_subscriber([emit, sid](const json& ev) {
      if (emit) emit(sid, ev);
    }, id);
    subs_.add(ctx.conn_id, sid, [this, id]() { mobile_.remove_subscriber(id); });
    json initial = mobile_.list_devices();
    if (emit) emit(sid, initial);
    return json{{"subscriptionId", sid}, {"devices", initial["devices"]}};
  }

  // Host secret vault (never returns plaintext secrets!)
  if (method == "secrets.list") return secrets_.list_bindings(params.value("projectId", ""));
  if (method == "secrets.set") {
    return secrets_.set_binding(params.value("projectId", ""), params.value("name", ""),
                                params.value("value", ""), params.value("kind", "host-vault"));
  }
  if (method == "secrets.delete") {
    return secrets_.delete_binding(params.value("projectId", ""), params.value("name", ""));
  }
  if (method == "secrets.checkReadiness") {
    return secrets_.check_readiness(params.value("projectId", ""), params.value("declarations", json::array()));
  }

  // Diagnostics & retired Bun AOT helper surface
  if (method == "experimental.bunAot") {
    return json{{"state", "not_installed"}, {"supported", false}, {"busy", false}};
  }
  if (method == "diagnostics.memory") {
    struct rusage ru {};
    int64_t rss_bytes = 0;
    if (getrusage(RUSAGE_SELF, &ru) == 0) {
#ifdef __APPLE__
      rss_bytes = static_cast<int64_t>(ru.ru_maxrss);
#else
      rss_bytes = static_cast<int64_t>(ru.ru_maxrss) * 1024;
#endif
    }
    return json{{"pid", static_cast<int64_t>(::getpid())}, {"rssBytes", rss_bytes}};
  }

  // Workspace cleanup
  if (method == "workspaceCleanup.reportUnsavedEditors") {
    if (!ctx.conn_id || !ctx.emit_event) return json{{"recorded", false}};
    if (!params.contains("worktreeIds") || !params["worktreeIds"].is_array() || params["worktreeIds"].size() > 5000) {
      return err_json("invalid_params", "Expected a list of workspace IDs.");
    }
    std::string reporter;
    if (params.contains("reporterId")) {
      if (!params["reporterId"].is_string() || (reporter = params["reporterId"].get<std::string>()).empty() ||
          utf8_to_utf16(reporter).size() > 128) return err_json("invalid_params", "Invalid reporting window.");
    }
    std::set<std::string> worktrees;
    for (const auto& id : params["worktreeIds"]) {
      if (!id.is_string() || id.get_ref<const std::string&>().empty() ||
          utf8_to_utf16(id.get_ref<const std::string&>()).size() > 4096) {
        return err_json("invalid_params", "Invalid workspace ID.");
      }
      worktrees.insert(id.get<std::string>());
    }
    return json{{"recorded", session_.report_unsaved(ctx.conn_id, reporter, std::move(worktrees), ctx.cancel_flag)}};
  }
  if (method == "workspaceCleanup.report") {
    auto report = catalog_.cleanup_report();
    const auto unsaved = session_.unsaved_worktrees();
    for (auto& row : report.at("candidates")) {
      if (unsaved.contains(row.at("worktreeId").get<std::string>())) {
        row["blockers"] = json::array({"dirty-editor-buffer"});
      }
    }
    return report;
  }
  if (method == "workspaceCleanup.preview" || method == "workspaceCleanup.scan") {
    return json{{"rows", json::array()}};
  }
  if (method == "workspaceCleanup.applyRules" || method == "workspaceCleanup.runNow") {
    return json{{"ok", true}, {"removed", json::array()}};
  }
  if (method == "workspaceCleanup.removeReviewed") {
    std::string err;
    json res = catalog_.cleanup_remove_reviewed(params, err, [this](const std::string& id) {
      return session_.unsaved_worktrees().contains(id);
    });
    if (!err.empty()) return err_json("cleanup_failed", err);
    return res;
  }

  // Project secrets, metadata, groups, host setups, and folder updates
  auto resolve_project_id = [&]() {
    return params.value("projectId", params.value("repoId", params.value("repo", params.value("id", "default"))));
  };
  if (method == "project.listSecretBindings") return secrets_.list_bindings(resolve_project_id());
  if (method == "project.setSecretBinding") {
    return secrets_.set_binding(resolve_project_id(), params.value("name", ""),
                                params.value("value", ""), params.value("kind", "host-vault"));
  }
  if (method == "project.deleteSecretBinding") {
    return secrets_.delete_binding(resolve_project_id(), params.value("name", ""));
  }
  if (method == "project.checkSecretsReadiness") {
    return secrets_.check_readiness(resolve_project_id(), params.value("declarations", json::array()));
  }
  if (method == "project.list") {
    return catalog_.list_projects();
  }
  if (method == "project.update") {
    std::string err;
    json patch = params.value("updates", params);
    json res = catalog_.update_project(resolve_project_id(), patch, err);
    if (!err.empty()) return err_json("project_update_failed", err);
    return res;
  }
  if (method == "projectHostSetup.list") {
    return catalog_.list_project_host_setups();
  }
  if (method == "projectHostSetup.update") {
    return catalog_.update_project_host_setup(params);
  }
  if (method == "folderWorkspace.list") {
    return catalog_.list_folder_workspaces();
  }
  if (method == "folderWorkspace.create") {
    return catalog_.add_folder_workspace(
        params.value("path", params.value("folderPath", "")),
        params.value("name", params.value("displayName", "")));
  }
  if (method == "folderWorkspace.update") {
    return catalog_.update_folder_workspace(params);
  }
  if (method == "folderWorkspace.delete") {
    return catalog_.delete_folder_workspace(
        params.value("folderWorkspaceId", params.value("id", "")));
  }
  if (method == "projectGroup.list") {
    return catalog_.list_project_groups();
  }
  if (method == "projectGroup.create") {
    return catalog_.create_project_group(params);
  }
  if (method == "projectGroup.update") {
    return catalog_.update_project_group(params);
  }
  if (method == "terminalDaemon.severedStatus") {
    return json{{"severed", false}, {"count", 0}, {"sessions", json::array()}, {"daemon", json{{"verdict", "live"}}}};
  }
  static int64_t s_max_terminals = 64;
  static const std::string s_daemon_nonce = generate_uuid_v4();
  if (method == "terminalDaemon.limit") {
    return json{{"maxTerminals", s_max_terminals}, {"daemonNonce", s_daemon_nonce}, {"editable", true}};
  }
  if (method == "terminalDaemon.setLimit") {
    int64_t next = params.value("maxTerminals", s_max_terminals);
    if (next >= 1 && next <= 1024) s_max_terminals = next;
    return json{{"ok", true}, {"maxTerminals", s_max_terminals}, {"daemonNonce", s_daemon_nonce}};
  }
  if (method == "projectGroup.scanNested") {
    std::string root_path = params.value("path", "");
    json repos = json::array();
    if (!root_path.empty()) {
      DIR* dir = ::opendir(root_path.c_str());
      if (dir) {
        while (struct dirent* ent = ::readdir(dir)) {
          std::string name(ent->d_name);
          if (name == "." || name == "..") continue;
          std::string sub = fs::join_path(root_path, name);
          if (fs::is_directory(sub) && fs::path_exists(fs::join_path(sub, ".git"))) {
            repos.push_back(json{{"path", sub}, {"name", name}});
          }
        }
        ::closedir(dir);
      }
    }
    return json{{"repos", repos}};
  }
  if (method == "projectGroup.importNested") {
    json group = catalog_.create_project_group(json{
        {"name", params.value("groupName", params.value("name", "Imported Group"))},
        {"parentPath", params.value("parentPath", "")},
        {"createdFrom", "import"}});
    if (params.contains("projectPaths") && params["projectPaths"].is_array()) {
      for (const auto& p : params["projectPaths"]) {
        if (p.is_string()) {
          std::string err;
          catalog_.add_repo(p.get<std::string>(), "git", err);
        }
      }
    }
    return group;
  }

  handled = false;
  return json{};
}

}  // namespace sunshine::daemon
