#include "orchestration/rpc_orchestration.hpp"

#include "common/brand.hpp"
#include "common/uuid.hpp"

namespace sunshine::orchestration {
namespace {

std::string extract_session_id(const std::string& addr) {
  if (addr.starts_with(brand::kSessionAddressPrefix)) {
    return addr.substr(brand::kSessionAddressPrefix.size());
  }
  if (addr.starts_with(brand::kLegacySessionAddressPrefix)) {
    return addr.substr(brand::kLegacySessionAddressPrefix.size());
  }
  return "";
}

json make_error(const std::string& code, const std::string& msg) {
  return json{{"error", {{"code", code}, {"message", msg}}}};
}

}  // namespace

RpcOrchestration::RpcOrchestration(OrchestrationDb& db,
                                   TwoLayerGuard& guard,
                                   PersonalService& personal,
                                   WorkerDock& dock)
    : db_(db), guard_(guard), personal_(personal), dock_(dock) {}

json RpcOrchestration::dispatch_rpc(const std::string& method,
                                    const json& params,
                                    const CallerIdentity& caller,
                                    bool& handled) {
  handled = true;

  // Enforce strict two-layer topology before mutating or dispatching.
  auto verdict = guard_.check_rpc(method, params, caller);
  if (!verdict.allowed) {
    return make_error(verdict.error_code, verdict.message);
  }

  // Personal roster / mode RPCs.
  if (method == "personal.getRepoSnapshot") return personal_.get_repo_snapshot(params);
  if (method == "personal.initRepoConfig") return personal_.init_repo_config(params);
  if (method == "personal.saveRepoConfig") return personal_.save_repo_config(params);
  if (method == "personal.getEffectiveRoster") return personal_.get_effective_roster(params);
  if (method == "personal.setMode") return personal_.set_mode(params);
  if (method == "personal.saveRepoSlots") return personal_.save_repo_slots(params);
  if (method == "personal.resetRepoSlots" || method == "personal.resetRepoConfig") {
    return personal_.reset_repo_slots(params);
  }
  if (method == "personal.startDevRun") return personal_.start_dev_run(params);
  if (method == "personal.recordBatonDispatched") return personal_.record_baton_dispatched(params);
  if (method == "personal.recordWaveDrained") return personal_.record_wave_drained(params);
  if (method == "personal.finishDevRun") return personal_.finish_dev_run(params);
  if (method == "personal.resolveSlot") return personal_.resolve_slot(params);
  if (method == "personal.getLeaderInstructions") return personal_.get_leader_instructions(params);

  // Idempotent retry-request check for mutating orchestration RPCs.
  std::string req_id = params.value("retryRequestId", params.value("requestId", ""));
  if (!req_id.empty()) {
    if (auto prior = db_.get_receipt(req_id)) return *prior;
  }

  if (method == "orchestration.runCreate") {
    auto r = db_.create_run(params);
    db_.save_receipt(req_id, method, r);
    return r;
  }
  if (method == "orchestration.runList") return json{{"runs", db_.list_runs()}};
  if (method == "orchestration.runShow") {
    auto r = db_.get_run(params.value("runId", ""));
    return r ? *r : make_error("not_found", "Run not found");
  }
  if (method == "orchestration.taskCreate") {
    auto r = db_.create_task(params);
    db_.save_receipt(req_id, method, r);
    return r;
  }
  if (method == "orchestration.taskUpdate") return db_.update_task(params);
  if (method == "orchestration.taskList") return json{{"tasks", db_.list_tasks(params.value("runId", ""))}};

  if (method == "orchestration.workerStart" || method == "orchestration.dispatch") {
    DispatchContext ctx;
    ctx.dispatch_id = params.value("dispatchId", "disp_" + generate_uuid_v4().substr(0, 8));
    ctx.run_id = params.value("runId", "");
    ctx.task_id = params.value("taskId", "");
    ctx.depth = 1;
    ctx.coordinator_address = params.value("coordinatorAddress",
                                           !caller.orca_session_id.empty()
                                               ? std::string(brand::kSessionAddressPrefix) + caller.orca_session_id
                                               : caller.handle);
    ctx.assignee_orca_session_id = params.value("sessionId", "");
    ctx.assignee_handle = params.value("handle", "");
    ctx.assignee_pane_key = params.value("paneKey", "");
    ctx.process_incarnation = params.value("processIncarnation", "");
    ctx.slot_id = params.value("slotId", "");
    ctx.worktree_id = params.value("worktreeId", "");
    ctx.status = "dispatched";
    db_.insert_dispatch(ctx);
    dock_.notify_dock_changed();
    json res{{"ok", true}, {"dispatchId", ctx.dispatch_id}, {"status", ctx.status}, {"depth", ctx.depth}};
    db_.save_receipt(req_id, method, res);
    return res;
  }

  if (method == "orchestration.workerDockRead") return dock_.read(params);
  if (method == "orchestration.workerDockResult") return dock_.result(params);
  if (method == "orchestration.workerDockAcknowledge") return dock_.acknowledge(params);
  if (method == "orchestration.workerKeepOpen") return dock_.keep_open(params.value("dispatchId", ""));
  if (method == "orchestration.workerAutoClose") {
    std::string did = params.value("dispatchId", "");
    return dock_.schedule_auto_close(
        did,
        [this](const std::string& id) {
          auto d = db_.find_dispatch(id);
          if (d && hooks_.stop_worker) hooks_.stop_worker(*d);
        },
        params.value("delaySeconds", 120));
  }
  if (method == "orchestration.workerDockStop" || method == "orchestration.workerStop" ||
      method == "orchestration.workerAbandon" || method == "orchestration.workerRelease" ||
      method == "orchestration.workerRetain") {
    std::string did = params.value("dispatchId", "");
    auto d = db_.find_dispatch(did);
    if (!d) return make_error("not_found", "Dispatch not found");
    if (method == "orchestration.workerDockStop" || method == "orchestration.workerStop" ||
        method == "orchestration.workerAbandon") {
      if (hooks_.stop_worker) hooks_.stop_worker(*d);
      db_.update_dispatch_status(did, method == "orchestration.workerAbandon" ? "failed" : "completed",
                                 "stopped", params.value("reason", "stopped by leader"));
      dock_.notify_dock_changed();
    }
    return json{{"ok", true}, {"dispatchId", did}, {"action", method}};
  }
  if (method == "orchestration.approvalAnswer") return dock_.answer_approval(params);

  if (method == "orchestration.partyLocation" || method == "orchestration.partyOpen") {
    std::string party = params.value("party", params.value("address", ""));
    if (hooks_.locate_party) return hooks_.locate_party(party);
    return json{{"party", party}, {"found", false}};
  }

  if (method == "orchestration.send") {
    std::string from = params.value("from", !caller.handle.empty() ? caller.handle : caller.orca_session_id);
    std::string to = params.value("to", "");
    std::string type = params.value("type", "status");
    std::string subject = params.value("subject", "");
    std::string body = params.value("body", "");
    std::string run_id = params.value("runId", "");
    std::string dispatch_id = params.value("dispatchId", "");
    if (to.empty()) return make_error("invalid_params", "Missing recipient (--to)");

    std::string msg_id = "msg_" + generate_uuid_v4().substr(0, 8);
    json recorded = db_.record_message(msg_id, run_id, from, to, type, subject, body, "", dispatch_id);

    if (type == "worker_done" && !dispatch_id.empty()) {
      std::string outcome = params.value("outcome", "succeeded");
      db_.update_dispatch_status(dispatch_id,
                                 outcome == "succeeded" ? "completed" : "failed",
                                 outcome,
                                 subject.empty() ? body.substr(0, 200) : subject);
      dock_.notify_dock_changed();
    }

    std::string sid = extract_session_id(to);
    bool delivered_chat = false;
    if (!sid.empty() && hooks_.deliver_chat_mail) {
      json mail_notice{
          {"messageId", msg_id},
          {"subject", subject},
          {"body", body},
          {"type", type},
          {"from",
           {
               {"orchestration", {{"message", "mail-notice"}, {"messageId", msg_id}, {"type", type}}},
               {"senders",
                json::array({json{{"party", from.starts_with("term_") || !from.empty()
                                                ? json{{"terminalHandle", from}}
                                                : json{{"sessionId", from}}}}})},
           }},
      };
      delivered_chat = hooks_.deliver_chat_mail(sid, mail_notice);
    }
    recorded["deliveredToChat"] = delivered_chat;
    db_.save_receipt(req_id, method, recorded);
    return recorded;
  }

  if (method == "orchestration.reply") {
    std::string reply_to = params.value("replyTo", params.value("messageId", ""));
    std::string from = params.value("from", !caller.handle.empty() ? caller.handle : caller.orca_session_id);
    std::string to = params.value("to", "");
    std::string body = params.value("body", "");
    std::string msg_id = "msg_" + generate_uuid_v4().substr(0, 8);
    json recorded = db_.record_message(msg_id, params.value("runId", ""), from, to, "reply",
                                       params.value("subject", "Reply"), body, reply_to);
    db_.save_receipt(req_id, method, recorded);
    return recorded;
  }

  if (method == "orchestration.inbox" || method == "orchestration.check") {
    std::string recipient = params.value("for", params.value("recipient", !caller.handle.empty() ? caller.handle : caller.orca_session_id));
    return json{{"messages", db_.list_inbox(recipient, params.value("unreadOnly", false))}};
  }
  if (method == "orchestration.ack") {
    std::string msg_id = params.value("messageId", "");
    std::string recipient = params.value("for", !caller.handle.empty() ? caller.handle : caller.orca_session_id);
    db_.acknowledge_message(msg_id, recipient);
    return json{{"ok", true}};
  }
  if (method == "orchestration.ask") {
    std::string gid = "gate_" + generate_uuid_v4().substr(0, 8);
    std::string from = params.value("from", !caller.handle.empty() ? caller.handle : caller.orca_session_id);
    return db_.create_gate(gid, params.value("runId", ""), params.value("question", ""), from, params.value("to", ""));
  }
  if (method == "orchestration.gateAnswer") {
    return db_.answer_gate(params.value("gateId", ""), params.value("answer", ""));
  }
  if (method == "orchestration.gateList") {
    return json{{"gates", db_.list_gates(params.value("runId", ""))}};
  }
  if (method == "orchestration.status") {
    return json{
        {"runs", db_.list_runs()},
        {"workerDock", dock_.read(json::object())},
        {"pendingApprovals", dock_.list_approvals()["approvals"]},
    };
  }

  handled = false;
  return json{};
}

}  // namespace sunshine::orchestration
