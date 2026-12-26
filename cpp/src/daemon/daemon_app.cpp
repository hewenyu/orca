#include "daemon/daemon_app.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/log.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <unistd.h>

#include <chrono>
#include <cstdio>
#include <thread>

namespace sunshine::daemon {
namespace {

json err_json(const std::string& code, const std::string& msg) {
  return json{{"error", {{"code", code}, {"message", msg}}}};
}

}  // namespace

DaemonApp::DaemonApp(DaemonConfig cfg)
    : cfg_(std::move(cfg)),
      auth_token_(crypto::base64url_encode(crypto::random_bytes(32))),
      meta_path_(fs::join_path(cfg_.profile_dir, std::string(brand::kRuntimeMetadataFile))),
      lock_path_(fs::join_path(cfg_.profile_dir, std::string(brand::kDaemonLockFile))),
      sock_path_(fs::join_path(cfg_.profile_dir, std::string(brand::kRuntimeSocketFile))),
      profile_(cfg_.profile_dir),
      settings_(profile_),
      catalog_(profile_),
      layout_(profile_),
      session_(profile_),
      secrets_(cfg_.profile_dir),
      vault_(cfg_.profile_dir),
      orch_db_(cfg_.profile_dir),
      two_layer_guard_(orch_db_),
      personal_(settings_),
      dock_(orch_db_),
      rpc_orch_(orch_db_, two_layer_guard_, personal_, dock_),
      journal_(cfg_.profile_dir),
      attachments_(cfg_.profile_dir),
      hook_server_(cfg_.profile_dir, dock_),
      agent_sessions_(cfg_.profile_dir, journal_, attachments_, hook_server_, dock_, catalog_, session_, settings_),
      pty_client_(cfg_.profile_dir) {}

DaemonApp::~DaemonApp() { stop(); }

int DaemonApp::start() {
  if (!fs::ensure_dir(cfg_.profile_dir, 0700)) {
    log::error("Failed to create profile directory: " + cfg_.profile_dir);
    return 1;
  }

  // Single-instance flock lock; conflict exits with code 3.
  lock_fd_ = fs::try_acquire_instance_lock(lock_path_);
  if (lock_fd_ == -2) {
    log::warn("Another Sunshine daemon holds lock: " + lock_path_);
    return brand::kSingleInstanceExitCode;
  }
  if (lock_fd_ < 0) {
    log::error("Failed to acquire instance lock: " + lock_path_);
    return 1;
  }

  if (!profile_.open() || !orch_db_.open() || !journal_.open() || !vault_.open()) {
    log::error("Failed to open one or more SQLite databases");
    return 1;
  }
  settings_.load();
  catalog_.load();
  catalog_.ensure_default_home_workspace();
  layout_.load();
  session_.load();
  agent_sessions_.start();
  secrets_.load();
  personal_.set_repo_registered_check([this](const std::string& p) {
    return catalog_.is_registered_repo_path(p);
  });

  hook_server_.start();

  // Wire orchestration hooks into structured chats and PTY host.
  for (const auto& d : orch_db_.list_dispatches()) {
    if (d.is_chat_worker() && (d.status == "dispatched" || d.status == "pending")) {
      settle_worker(d.assignee_orca_session_id, true);
    }
  }
  worker_status_ = journal_.subscribe_status([this](const json& ev) {
    auto state = ev.value("state", "");
    if (state == "idle" || state == "error") settle_worker(ev.at("sessionId"));
  });
  orchestration::OrchestrationHooks ohooks;
  ohooks.start_worker = [this](const auto& p, const auto& caller) { return start_worker(p, caller); };
  ohooks.deliver_chat_mail = [this](const std::string& sid, const json& mail_notice) {
    return agent_sessions_.deliver_chat_mail(sid, mail_notice);
  };
  ohooks.stop_worker = [this](const orchestration::DispatchContext& ctx) {
    if (ctx.is_chat_worker()) {
      auto turn = journal_.latest_turn(ctx.assignee_orca_session_id);
      if (!turn.is_object() || turn.at("turn").value("state", "") != "running") return false;
      bool handled = false;
      auto result = agent_sessions_.dispatch_rpc("agentSession.cancel",
          {{"sessionId", ctx.assignee_orca_session_id}, {"turnId", turn.at("turn").at("turnId")}}, handled);
      if (!handled || !result.value("cancelled", false)) return false;
      auto ended = journal_.wait_for_request(turn.at("turn").at("userItemId"), 5000, nullptr);
      return ended.value("status", "") == "done" && ended.value("outcome", "") == "cancellation";
    }
    if (!ctx.assignee_handle.empty() && pty_client_.is_connected()) {
      pty_client_.request("kill", json{{"ptyId", ctx.assignee_handle}}, 3000);
    }
    return true;
  };
  ohooks.locate_party = [this](const std::string& party) {
    std::string sid = party;
    if (party.starts_with("dispatch:")) {
      if (auto entry = orch_db_.find_dispatch(party.substr(9))) {
        sid = entry->assignee_orca_session_id;
        if (sid.empty() && !entry->assignee_handle.empty() && entry->status == "dispatched") {
          return json{{"party", party}, {"found", true},
                      {"location", {{"kind", "terminal"}, {"handle", entry->assignee_handle}}}};
        }
      }
    }
    for (auto prefix : {brand::kSessionAddressPrefix, brand::kLegacySessionAddressPrefix}) {
      if (sid.starts_with(prefix)) {
        sid.erase(0, prefix.size());
        break;
      }
    }
    if (auto s = journal_.get_session(sid)) {
      return json{{"party", party}, {"found", true}, {"kind", "chat"}, {"worktreeId", s->worktree_id},
                  {"location", {{"kind", "chat"}, {"sessionId", sid}, {"worktreeId", s->worktree_id}}}};
    }
    if (rpc_terminal_ && (party.starts_with("term_") || party.starts_with("pty_")) &&
        rpc_terminal_->has_terminal(party)) {
      return json{{"party", party}, {"found", true}, {"location", {{"kind", "terminal"}, {"handle", party}}}};
    }
    return json{{"party", party}, {"found", false}, {"location", nullptr}};
  };
  rpc_orch_.set_hooks(std::move(ohooks));

  // Mobile E2EE v2 listener.
  mobile_ = std::make_unique<net::MobileE2eeListener>(
      cfg_.profile_dir,
      [this](const net::WsConnectionPtr& conn,
             const net::MobilePeerAuth& auth,
             const json& req,
             std::function<void(const json&)> reply,
             std::function<void(const std::vector<uint8_t>&)> reply_bin) {
        std::string method = req.value("method", "");
        json req_id = req.value("id", json(nullptr));
        static std::string cached_runtime_id;
        auto get_runtime_id = [&]() -> std::string {
          if (cached_runtime_id.empty() && rpc_workbench_) {
            bool h = false;
            RpcContext sc;
            sc.caller.kind = "desktop";
            json st = rpc_workbench_->dispatch("status.get", json::object(), sc, h);
            cached_runtime_id = st.value("runtimeId", "");
          }
          return cached_runtime_id;
        };
        json meta_obj = json{{"runtimeId", get_runtime_id()}};
        if (!net::MobileE2eeListener::is_mobile_rpc_allowed(method)) {
          reply(json{{"id", req_id},
                     {"ok", false},
                     {"error", json{{"code", "forbidden"}, {"message", "Method not allowed on mobile"}}},
                     {"_meta", meta_obj}});
          return;
        }
        if (method == "pairing.exchangeTicket") {
          std::string tok = req.value("params", json::object()).value("deviceToken", "");
          std::string em;
          json exchanged = mobile_->exchange_ticket(auth.device_id, tok, em);
          if (!em.empty()) {
            reply(json{{"id", req_id}, {"ok", false}, {"error", json{{"code", "unauthorized"}, {"message", em}}}, {"_meta", meta_obj}});
          } else {
            reply(json{{"id", req_id}, {"ok", true}, {"result", exchanged}, {"_meta", meta_obj}});
          }
          return;
        }
        bool is_stream = method.ends_with(".subscribe") ||
                         method == "terminal.multiplex" ||
                         method == "files.watch" ||
                         method == "orchestration.workerDockSubscribe" ||
                         method == "orchestration.workerApprovalsSubscribe" ||
                         method == "personal.subscribeRepoState" ||
                         method == "agentSession.subscribe" ||
                         method == "agentSession.subscribeStatus" ||
                         method == "agentStatus.subscribe" ||
                         method == "aiVault.subscribeScanProgress";
        RpcContext ctx;
        ctx.conn_id = 1000000ULL + conn->id();
        ctx.is_mobile = true;
        ctx.caller.kind = "mobile";
        ctx.caller.orca_session_id = auth.device_id;
        ctx.emit_event = [reply, req_id, meta_obj](const std::string&, const json& ev) {
          reply(json{{"id", req_id}, {"ok", true}, {"streaming", true}, {"result", ev}, {"_meta", meta_obj}});
        };
        ctx.send_binary = reply_bin;
        json params = req.value("params", json::object());
        if (is_stream) {
          params["subscriptionId"] = req_id.is_string() ? req_id.get<std::string>() : req_id.dump();
        }
        json res = dispatch_rpc(method, params, ctx);
        if (res.contains("error")) {
          reply(json{{"id", req_id}, {"ok", false}, {"error", res["error"]}, {"_meta", meta_obj}});
        } else if (!is_stream) {
          reply(json{{"id", req_id}, {"ok", true}, {"result", res}, {"_meta", meta_obj}});
        }
      },
      [this](net::WsConnection::Id id) {
        uint64_t cid = 1000000ULL + id;
        subs_.drop_conn(cid);
        session_.drop_connection(cid);
        if (rpc_terminal_) rpc_terminal_->drop_conn(cid);
      });

  rpc_workbench_ = std::make_unique<RpcWorkbench>(
      cfg_.profile_dir, catalog_, layout_, session_, settings_, secrets_, *mobile_, subs_);
  rpc_git_files_ = std::make_unique<RpcGitFiles>(
      files_, trash_, git_, ports_, links_, skills_, vault_, subs_);
  rpc_terminal_ = std::make_unique<RpcTerminal>(pty_client_, hook_server_, settings_, catalog_, session_, layout_, subs_);
  rpc_terminal_->list_live_pty_ids_if_running();
  agent_sessions_.set_terminal_launcher([this](const json& p) { return rpc_terminal_->launch_agent(p); });
  layout_.set_pty_hooks(
      [this](const std::string& ws_id,
             const std::string& tab_id,
             const std::string& leaf_id,
             const std::string& launch_agent) {
        return rpc_terminal_->spawn_for_pane(ws_id, tab_id, leaf_id, launch_agent);
      },
      [this]() { return rpc_terminal_->list_live_pty_ids_if_running(); },
      [this](const std::string& pty_id) { rpc_terminal_->kill_pty(pty_id); });
  layout_.reconcile_live_ptys();

  net::HttpWsConfig ws_cfg;
  ws_cfg.bind_ip = "127.0.0.1";
  ws_cfg.port = cfg_.local_port;
  ws_cfg.http_handler = [this](const net::HttpRequest& req) -> std::optional<net::HttpResponse> {
    if (req.path == "/local-health") {
      int st = net::verify_local_desktop_request(req, auth_token_);
      net::HttpResponse r;
      r.status = st;
      r.headers["Cache-Control"] = "no-store";
      if (st == 200) {
        r.body = json{{"pid", static_cast<int64_t>(::getpid())}}.dump();
      } else {
        r.body = json{{"error", st}}.dump();
      }
      return r;
    }
    return std::nullopt;
  };
  ws_cfg.ws_verify = [this](const net::HttpRequest& req) {
    if (req.path != "/local-ws") return 404;
    return net::verify_local_desktop_request(req, auth_token_);
  };
  ws_cfg.on_ws_message = [this](net::WsConnectionPtr conn, bool is_binary, std::string payload) {
    handle_local_ws_message(std::move(conn), is_binary, std::move(payload));
  };
  ws_cfg.on_ws_close = [this](net::WsConnectionPtr conn, uint16_t) {
    {
      std::lock_guard lock(cancel_mu_);
      for (auto& [key, flag] : request_cancels_) {
        if (key.first == conn->id()) flag->store(true);
      }
    }
    journal_.wake_waits();
    subs_.drop_conn(conn->id());
    session_.drop_connection(conn->id());
    layout_.drop_view(conn->id());
    if (rpc_terminal_) rpc_terminal_->drop_conn(conn->id());
  };

  local_server_ = std::make_unique<net::HttpWsServer>(std::move(ws_cfg));
  if (!local_server_->start()) {
    log::error("Failed to start local HTTP/WS server on 127.0.0.1");
    return 1;
  }

  unix_server_ = std::make_unique<net::NdjsonUnixServer>(
      sock_path_,
      [this](net::NdjsonConnPtr conn, const json& msg) { handle_unix_message(std::move(conn), msg); });
  unix_server_->start();

  if (cfg_.lan || settings_.get_settings(false).value("mobileAccessEnabled", false)) {
    std::string err;
    if (!mobile_->start_on_address("0.0.0.0", err)) {
      log::error("Failed to start mobile E2EE listener: " + err);
    }
  }

  write_runtime_metadata();
  std::fprintf(stdout, "ready\n");
  std::fflush(stdout);
  return 0;
}

void DaemonApp::write_runtime_metadata() {
  std::string ws_endpoint = "ws://127.0.0.1:" + std::to_string(local_server_->bound_port());
  json transports = json::array({
      json{{"kind", "websocket"}, {"endpoint", ws_endpoint}},
      json{{"kind", "socket"}, {"path", sock_path_}},
  });
  json meta = json::object();
  meta["pid"] = static_cast<int64_t>(::getpid());
  meta["authToken"] = auth_token_;
  meta["protocolVersion"] = 1;
  meta["appName"] = std::string(brand::kProductName);
  meta["transports"] = transports;
  fs::write_secure_file_atomic(meta_path_, meta.dump(2) + "\n");
}

void DaemonApp::remove_runtime_metadata() {
  ::unlink(meta_path_.c_str());
  ::unlink(sock_path_.c_str());
}

json DaemonApp::dispatch_rpc(const std::string& method, const json& params, const RpcContext& ctx) {
  if (method == "terminal.sendPrompt") return dispatch_rpc("terminal.send", params, ctx);
  if (method == "rpc.cancel") {
    std::string req_id = params.value("id", params.value("requestId", ""));
    std::lock_guard<std::mutex> lk(cancel_mu_);
    if (auto it = request_cancels_.find({ctx.conn_id, req_id}); it != request_cancels_.end()) {
      it->second->store(true);
    }
    return json{{"ok", true}};
  }
  if (method == "rpc.unsubscribe") {
    subs_.cancel_sub(ctx.conn_id, params.value("subscriptionId", ""));
    return json{{"ok", true}};
  }

  // Personal & orchestration subscriptions.
  if (method == "personal.subscribeRepoState") {
    std::string sid = params.value("subscriptionId", "per_" + generate_uuid_v4().substr(0, 8));
    std::string repo = params.value("repoPath", "");
    auto emit = ctx.emit_event;
    uint64_t id = personal_.subscribe_repo_state(repo, [emit, sid](const json& snap) {
      if (emit) emit(sid, snap);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { personal_.unsubscribe_repo_state(id); });
    json initial = personal_.get_repo_snapshot(params);
    if (initial.contains("error")) {
      subs_.cancel_sub(ctx.conn_id, sid);
      return initial;
    }
    if (emit) emit(sid, initial);
    return json{{"subscriptionId", sid}, {"snapshot", initial}};
  }
  if (method == "orchestration.workerDockSubscribe") {
    std::string sid = params.value("subscriptionId", "dock_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    auto refresh = [this, emit, sid, params, order = std::make_shared<std::mutex>()](const json&) {
      std::lock_guard lock(*order);
      if (emit) emit(sid, dock_.read(params));
    };
    uint64_t id = dock_.subscribe_dock(refresh);
    subs_.add(ctx.conn_id, sid, [this, id]() { dock_.unsubscribe_dock(id); });
    refresh(nullptr);
    return json{{"subscriptionId", sid}};
  }
  if (method == "orchestration.workerApprovalsSubscribe") {
    std::string sid = params.value("subscriptionId", "appr_" + generate_uuid_v4().substr(0, 8));
    auto party = params.value("party", "");
    auto refresh = [this, emit = ctx.emit_event, sid, party, order = std::make_shared<std::mutex>()](const json&) {
      if (!emit) return;
      std::lock_guard lock(*order);
      if (party.empty()) return emit(sid, dock_.list_approvals());
      for (const auto& frame : dock_.approval_frames(party)) emit(sid, frame);
    };
    uint64_t id = dock_.subscribe_approvals(refresh);
    uint64_t owners = dock_.subscribe_dock(refresh);
    subs_.add(ctx.conn_id, sid, [this, id, owners]() {
      dock_.unsubscribe_approvals(id);
      dock_.unsubscribe_dock(owners);
    });
    refresh(nullptr);
    return json{{"subscriptionId", sid}};
  }
  if (method == "agentSession.subscribe") {
    std::string sid = params.value("subscriptionId", "as_" + generate_uuid_v4().substr(0, 8));
    std::string sess_id = params.value("sessionId", "");
    auto emit = ctx.emit_event;
    uint64_t id = journal_.subscribe(sess_id, [emit, sid](const json& ev) {
      if (emit) emit(sid, ev);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { journal_.unsubscribe(id); });
    return json{{"subscriptionId", sid}};
  }
  if (method == "agentSession.subscribeStatus") {
    std::string sid = params.value("subscriptionId", "ast_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = journal_.subscribe_status([emit, sid](const json& ev) {
      if (emit) emit(sid, ev);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { journal_.unsubscribe_status(id); });

    return json{{"subscriptionId", sid}};
  }
  if (method == "agentStatus.subscribe") {
    std::string sid = params.value("subscriptionId", "st_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = hook_server_.subscribe_status([emit, sid](const json& snap) {
      if (emit) emit(sid, snap);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { hook_server_.unsubscribe_status(id); });
    json items = hook_server_.get_snapshot();
    json initial{{"rows", items}, {"statuses", items}};
    if (emit) emit(sid, initial);
    return json{{"subscriptionId", sid}, {"snapshot", initial}, {"rows", items}};
  }

  if (method == "notifications.subscribe") {
    std::string sid = params.value("subscriptionId", "notif_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    if (emit) emit(sid, json{{"type", "ready"}, {"epoch", 1}});
    subs_.add(ctx.conn_id, sid, []() {});
    return json{{"subscriptionId", sid}, {"type", "ready"}, {"epoch", 1}};
  }
  if (method == "notifications.getMissedSince") {
    return json{{"notifications", json::array()}, {"epoch", params.value("epoch", 1)}, {"truncated", false}};
  }

  // Enforce strict two-layer guard for ALL non-desktop callers across all routers.
  auto verdict = two_layer_guard_.check_rpc(method, params, ctx.caller);
  if (!verdict.allowed) {
    return err_json(verdict.error_code, verdict.message);
  }

  if ((method == "shell.fileOperation" || method.starts_with("files.") || method.starts_with("git.")) &&
      params.contains("worktree") && params["worktree"].is_string() &&
      (!params.contains("rootPath") || !params["rootPath"].is_string() ||
       params["rootPath"].get<std::string>().empty())) {
    json resolved = params;
    if (method == "shell.fileOperation" && resolved.value("expectedExecutionHostId", "local") != "local") {
      return err_json("phase1_surface_disabled", "Only local host file operations are supported");
    }
    auto wt_path = catalog_.resolve_worktree_path(resolved["worktree"].get<std::string>());
    if (!wt_path) return err_json("invalid_root", "Unknown worktree selector");
    resolved["rootPath"] = *wt_path;
    if (!resolved.contains("worktreePath")) resolved["worktreePath"] = *wt_path;
    bool handled = false;
    return rpc_git_files_->dispatch(method, resolved, ctx, handled);
  }

  bool handled = false;
  json res = rpc_workbench_->dispatch(method, params, ctx, handled);
  if (handled) return res;

  if (method == "aiVault.prepareSessionResume" && params.contains("sourceChat")) {
    return agent_sessions_.dispatch_rpc(method, params, handled);
  }

  res = rpc_git_files_->dispatch(method, params, ctx, handled);
  if (handled) return res;

  res = rpc_terminal_->dispatch(method, params, ctx, handled);
  if (handled) return res;

  res = rpc_orch_.dispatch_rpc(method, params, ctx.caller, handled);
  if (handled) return res;

  res = agent_sessions_.dispatch_rpc(method, params, handled, ctx.cancel_flag);
  if (handled) return res;

  return err_json("method_not_found", "Unknown RPC method: " + method);
}

void DaemonApp::handle_local_ws_message(net::WsConnectionPtr conn, bool is_binary, std::string payload) {
  if (is_binary) {
    std::vector<uint8_t> bytes(payload.begin(), payload.end());
    rpc_terminal_->handle_binary_frame(conn->id(), bytes);
    return;
  }
  json req = json::parse(payload, nullptr, false);
  if (req.is_discarded() || !req.is_object()) return;

  json req_id = req.value("id", json(nullptr));
  std::string method = req.value("method", "");
  json params = req.value("params", json::object());
  std::string req_key = req_id.is_string() ? req_id.get<std::string>() : req_id.dump();

  if (method == "rpc.cancel") {
    std::string target = params.value("id", params.value("requestId", ""));
    {
      std::lock_guard<std::mutex> lk(cancel_mu_);
      if (auto it = request_cancels_.find({conn->id(), target}); it != request_cancels_.end()) {
        it->second->store(true);
      }
    }
    journal_.wake_waits();
    subs_.cancel_sub(conn->id(), target);
    conn->send_text(json{{"id", req_id}, {"ok", true}, {"result", json{{"ok", true}}}}.dump());
    return;
  }

  bool is_stream = method.ends_with(".subscribe") ||
                   method == "terminal.multiplex" ||
                   method == "files.watch" ||
                   method == "orchestration.workerDockSubscribe" ||
                   method == "orchestration.workerApprovalsSubscribe" ||
                   method == "personal.subscribeRepoState" ||
                   method == "agentSession.subscribe" ||
                   method == "agentSession.subscribeStatus" ||
                   method == "agentStatus.subscribe" ||
                   method == "aiVault.subscribeScanProgress";

  if (inflight_count_.load() >= kMaxInflight) {
    conn->send_text(json{{"id", req_id}, {"ok", false}, {"error", json{{"code", "runtime_busy"}, {"message", "Max concurrent requests exceeded"}}}}.dump());
    return;
  }
  inflight_count_.fetch_add(1);
  auto cancel = std::make_shared<std::atomic<bool>>(false);
  {
    std::lock_guard<std::mutex> lk(cancel_mu_);
    if (!request_cancels_.try_emplace(std::make_pair(conn->id(), req_key), cancel).second) {
      inflight_count_.fetch_sub(1);
      conn->send_text(json{{"id", req_id}, {"ok", false}, {"error", {{"code", "invalid_argument"},
                      {"message", "Request ID already in use"}}}}.dump());
      return;
    }
  }

  if (is_stream) {
    params["subscriptionId"] = req_key;
  }

  RpcContext ctx;
  ctx.conn_id = conn->id();
  ctx.is_mobile = false;
  ctx.caller.kind = "desktop";
  ctx.cancel_flag = cancel.get();
  ctx.emit_event = [conn, req_id](const std::string&, const json& ev) {
    conn->send_text(json{{"id", req_id}, {"ok", true}, {"streaming", true}, {"result", ev}}.dump());
  };
  ctx.send_binary = [conn](const std::vector<uint8_t>& frame) {
    conn->send_binary(frame);
  };

  auto finish = [this, conn, req_id, req_key, cancel, is_stream](json res) {
    {
      std::lock_guard lock(cancel_mu_);
      request_cancels_.erase({conn->id(), req_key});
    }
    inflight_count_.fetch_sub(1);
    if (cancel->load()) return;
    if (res.contains("error")) {
      conn->send_text(json{{"id", req_id}, {"ok", false}, {"error", res["error"]}}.dump());
    } else if (!is_stream) {
      conn->send_text(json{{"id", req_id}, {"ok", true}, {"result", res}}.dump());
    }
  };
  if (method == "agent.wait" || method == "agentSession.commands" ||
      (method == "agentSession.modelCatalog" && params.contains("waitForListing")) ||
      ((method == "terminal.send" || method == "terminal.sendPrompt") && params.contains("waitSubmitMs"))) {
    std::lock_guard lock(waiters_mu_);
    std::erase_if(waiters_, [](auto& waiter) {
      return waiter.wait_for(std::chrono::seconds(0)) == std::future_status::ready;
    });
    if (waiters_.size() < kMaxInflight / 2 && !stopping_.load()) {
      try {
        waiters_.push_back(std::async(std::launch::async, [this, method, params, ctx, finish] {
          finish(dispatch_rpc(method, params, ctx));
        }));
        return;
      } catch (const std::system_error&) {
      }
    }
    return finish(err_json("runtime_busy", "Too many concurrent waits"));
  }
  finish(dispatch_rpc(method, params, ctx));
}

void DaemonApp::handle_unix_message(net::NdjsonConnPtr conn, const json& req) {
  if (!req.is_object()) return;
  json req_id = req.value("id", json(nullptr));
  std::string tok = req.value("authToken", "");
  if (!tok.empty() && !crypto::constant_time_equal(tok, auth_token_)) {
    conn->send_json(json{{"id", req_id}, {"error", {{"code", "unauthorized"}, {"message", "Invalid auth token"}}}});
    return;
  }
  std::string method = req.value("method", "");
  json params = req.value("params", json::object());
  json cobj = req.value("caller", json::object());

  RpcContext ctx;
  ctx.conn_id = 2000000ULL;
  ctx.cancel_flag = &stopping_;
  ctx.is_mobile = false;
  ctx.caller.kind = cobj.value("kind", "cli");
  ctx.caller.orca_session_id = cobj.value("orcaSessionId", "");
  ctx.caller.handle = cobj.value("handle", "");
  ctx.caller.pane_key = cobj.value("paneKey", "");
  ctx.caller.process_incarnation = cobj.value("processIncarnation", "");

  json res = dispatch_rpc(method, params, ctx);
  if (res.contains("error")) {
    conn->send_json(json{{"id", req_id}, {"error", res["error"]}});
  } else {
    conn->send_json(json{{"id", req_id}, {"result", res}});
  }
}

void DaemonApp::wait_until_stopped(const std::atomic<bool>& requested) {
  while (!stopping_.load() && !requested.load(std::memory_order_relaxed)) {
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
  }
  stop();
}

void DaemonApp::stop() {
  if (stopping_.exchange(true)) return;
  files_.stop_all_watches();
  if (worker_status_) journal_.unsubscribe_status(worker_status_);
  agent_sessions_.stop_all();
  hook_server_.stop();
  if (mobile_) mobile_->stop();
  if (unix_server_) unix_server_->stop();
  if (local_server_) local_server_->stop(1012);
  {
    std::lock_guard lock(waiters_mu_);
    waiters_.clear();
  }
  pty_client_.disconnect();
  remove_runtime_metadata();
  if (lock_fd_ >= 0) {
    fs::release_instance_lock(lock_fd_);
    lock_fd_ = -1;
  }
}

}  // namespace sunshine::daemon
