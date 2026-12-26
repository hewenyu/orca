#include "orchestration/rpc_orchestration.hpp"

#include "common/brand.hpp"
#include "common/uuid.hpp"
#include "common/utf_hash.hpp"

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

std::string caller_address(const CallerIdentity& caller) {
  if (!caller.orca_session_id.empty()) {
    return std::string(brand::kLegacySessionAddressPrefix) + caller.orca_session_id;
  }
  return caller.handle;
}

bool same_party(const std::string& a, const std::string& b) {
  auto first = extract_session_id(a);
  return a == b || (!first.empty() && first == extract_session_id(b));
}

json chat_notice(const json& mail) {
  auto sender = mail.at("from").get<std::string>();
  if (sender.empty()) sender = "local";
  auto session = extract_session_id(sender);
  auto dispatch = mail.value("dispatchId", "");
  auto subject = mail.value("subject", "");
  auto body = mail.value("body", "");
  auto id = mail.value("messageId", "");
  auto type = mail.value("type", "");
  bool terminal = sender.starts_with("term_") || sender.starts_with("pty_");
  json party{{"address", sender}, {"terminalHandle", terminal ? json(sender) : json(nullptr)},
             {"orcaSessionId", session.empty() ? json(nullptr) : json(session)}};
  json source{{"kind", "agent"}, {"senders", json::array({json{{"party", party}, {"name", nullptr}}})}};
  std::string text = "From: " + sender + " (" + type + ")\nSubject: ";
  auto begin = utf8_to_utf16(text).size();
  auto end = begin + utf8_to_utf16(subject).size();
  text += subject + "\n\n" + body;
  json content{{"subject", json::array({begin, end})},
               {"body", json::array({end + 2, end + 2 + utf8_to_utf16(body).size()})}};
  text += "\n[Reply: " + std::string(brand::kCliCommand) + " orchestration reply --id " + id + " --body \"...\"]";
  json message{{"messageId", id}, {"runId", mail.at("runId")}, {"from", sender}, {"content", content}};
  source["orchestration"] = {{"message", "mail-notice"}, {"mailbox", mail.at("to")},
                              {"dispatchId", dispatch.empty() ? json(nullptr) : json(dispatch)},
                              {"messages", json::array({message})}};
  return {{"messageId", id}, {"body", text}, {"subject", subject}, {"type", type}, {"from", source}};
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

  if (method == "orchestration.workerStart" && (params.contains("spec") || params.contains("task") ||
      (params.value("sessionId", "").empty() && params.value("handle", "").empty()))) {
    if (!hooks_.start_worker) return make_error("unavailable", "Worker launch unavailable");
    return hooks_.start_worker(params, caller);
  }

  // Idempotent retry-request check for mutating orchestration RPCs.
  std::string req_id = params.value("retryRequestId", params.value("requestId", ""));
  if (!req_id.empty()) {
    if (auto prior = db_.get_receipt(req_id)) return *prior;
  }

  if (method == "orchestration.runCreate") {
    auto request = params;
    if (!request.contains("coordinatorAddress")) request["coordinatorAddress"] = params.value("from", caller_address(caller));
    auto r = db_.create_run(request);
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
    if (!db_.insert_dispatch(ctx)) return make_error("dispatch_conflict", "Dispatch already exists");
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
    std::string did = params.value("dispatch", params.value("dispatchId", ""));
    auto d = db_.find_dispatch(did);
    auto party = params.value("party", caller_address(caller));
    if (!d || (!party.empty() && !d->coordinator_address.empty() && !same_party(party, d->coordinator_address))) {
      return make_error("not_found", "Dispatch not found");
    }
    if (method == "orchestration.workerDockStop" || method == "orchestration.workerStop" ||
        method == "orchestration.workerAbandon") {
      if (d->status != "dispatched" && d->status != "pending") {
        return json{{"ok", true}, {"dispatchId", did}, {"state", d->status}, {"status", d->status},
                    {"alreadySettled", true}, {"processAction", "none"}, {"action", method}};
      }
      if (hooks_.stop_worker && !hooks_.stop_worker(*d)) {
        return make_error("worker_stop_failed", "The worker could not be stopped");
      }
      if (d->is_chat_worker()) {
        return json{{"ok", true}, {"dispatchId", did}, {"state", "stopped"}, {"alreadySettled", false},
                    {"processAction", "interrupted"}, {"action", method}};
      }
      db_.update_dispatch_status(did, method == "orchestration.workerAbandon" ? "failed" : "completed",
                                 "stopped", params.value("reason", "stopped by leader"));
      dock_.notify_dock_changed();
      return json{{"ok", true}, {"dispatchId", did}, {"state", "stopped"}, {"alreadySettled", false},
                  {"processAction", "stopped"}, {"action", method}};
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
    std::string from = params.value("from", caller_address(caller));
    std::string to = params.value("to", "");
    std::string type = params.value("type", "status");
    std::string subject = params.value("subject", "");
    std::string body = params.value("body", "");
    std::string run_id = params.value("runId", "");
    std::string dispatch_id = params.value("dispatchId", "");
    if (to.empty()) return make_error("invalid_params", "Missing recipient (--to)");

    std::string msg_id = "msg_" + generate_uuid_v4();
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
      delivered_chat = hooks_.deliver_chat_mail(sid, chat_notice(recorded));
    }
    recorded["deliveredToChat"] = delivered_chat;
    db_.save_receipt(req_id, method, recorded);
    return recorded;
  }

  if (method == "orchestration.reply") {
    auto reply_to = params.value("replyTo", params.value("messageId", params.value("id", "")));
    auto parent = db_.message_header(reply_to);
    if (!parent) return make_error("not_found", "Original message not found");
    auto actual = caller_address(caller);
    auto from = params.value("from", actual);
    if (from.empty() && caller.kind == "desktop") from = parent->at("to");
    if (from.empty() || !same_party(from, parent->at("to")) || (!actual.empty() && !same_party(from, actual))) {
      return make_error("invalid_params", "Only the original recipient can reply to this message");
    }
    auto to = parent->at("from").get<std::string>();
    if (to.empty() || (params.contains("to") && !same_party(params.at("to"), to))) {
      return make_error("invalid_params", "Reply address does not match the original sender");
    }
    auto resolved = params;
    resolved["to"] = to;
    auto check = guard_.check_rpc(method, resolved, caller);
    if (!check.allowed) return make_error(check.error_code, check.message);
    auto subject = params.value("subject", "Re: " + parent->value("subject", ""));
    auto msg_id = "msg_" + generate_uuid_v4();
    auto recorded = db_.record_message(msg_id, parent->at("runId"), from, to, "reply",
                                       subject, params.value("body", ""), reply_to);
    auto sid = extract_session_id(to);
    recorded["deliveredToChat"] = !sid.empty() && hooks_.deliver_chat_mail &&
                                    hooks_.deliver_chat_mail(sid, chat_notice(recorded));
    db_.save_receipt(req_id, method, recorded);
    return recorded;
  }

  if (method == "orchestration.inbox" || method == "orchestration.check") {
    std::string recipient = params.value("for", params.value("recipient", caller_address(caller)));
    return json{{"messages", db_.list_inbox(recipient, params.value("unreadOnly", false))}};
  }
  if (method == "orchestration.ack") {
    std::string msg_id = params.value("messageId", "");
    std::string recipient = params.value("for", caller_address(caller));
    db_.acknowledge_message(msg_id, recipient);
    return json{{"ok", true}};
  }
  if (method == "orchestration.ask") {
    std::string gid = "gate_" + generate_uuid_v4().substr(0, 8);
    std::string from = params.value("from", caller_address(caller));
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
