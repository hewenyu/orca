#include "daemon/daemon_app.hpp"

#include "agents/harness_process.hpp"
#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

namespace sunshine::daemon {
namespace {

using agents::string_field;

json refuse(const std::string& code, const std::string& message) {
  return {{"error", {{"code", code}, {"message", message}}}};
}

std::string canonical_party(std::string party) {
  if (party.starts_with(brand::kLegacySessionAddressPrefix)) {
    return std::string(brand::kSessionAddressPrefix) + party.substr(brand::kLegacySessionAddressPrefix.size());
  }
  return party;
}

}  // namespace

json DaemonApp::start_worker(const json& params, const orchestration::CallerIdentity& caller) {
  auto owner = caller.orca_session_id.empty() ? caller.handle :
               std::string(brand::kSessionAddressPrefix) + caller.orca_session_id;
  auto from = canonical_party(string_field(params, "from", string_field(params, "coordinatorAddress", owner)));
  if (from.empty() || (!owner.empty() && owner != from)) {
    return refuse("invalid_params", "Start the worker from its owning chat or terminal");
  }
  auto agent = string_field(params, "agent");
  auto task = string_field(params, "task", string_field(params, "taskId"));
  auto spec = string_field(params, "spec");
  auto title = string_field(params, "taskTitle", string_field(params, "name"));
  auto run = string_field(params, "run", string_field(params, "runId"));
  bool retry = params.contains("retryRequestId");
  auto op = string_field(params, retry ? "retryRequestId" : "requestId", retry ? "" : generate_client_operation_id());
  if (op.empty()) return refuse("invalid_params", "Missing worker request ID");
  auto key = "worker-start:" + op;
  auto intent = params;
  intent.erase("requestId");
  intent.erase("retryRequestId");
  intent["from"] = from;
  auto fingerprint = agents::JournalEngine::compute_envelope_fingerprint("orchestration.workerStart", intent);
  std::lock_guard lock(worker_starts_[std::hash<std::string>{}(key) % worker_starts_.size()]);
  if (auto cached = journal_.lookup_envelope(key, fingerprint)) return *cached;
  if (retry) return refuse("agent_replay_unavailable", "Unknown worker start. No worker was started.");
  if (agent == "agy") agent = "antigravity";
  if (agent == "claude-code") agent = "claude";
  if (agent != "codex" && agent != "claude" && agent != "antigravity") {
    return refuse("unsupported", "Select a local Codex, Claude Code or Antigravity worker");
  }
  if (task.empty() == trim(spec).empty()) return refuse("invalid_params", "Supply either --spec or --task");
  if (params.contains("terminal") || params.contains("retryOf") || params.contains("deps") ||
      params.contains("sessionId") || params.contains("handle") || params.contains("baseBranch") ||
      string_field(params, "surface", "chat") != "chat") {
    return refuse("unsupported", "Choose a new chat in an existing workspace");
  }
  auto selector = string_field(params, "worktree", string_field(params, "worktreeId", "current"));
  if (selector == "current") {
    selector.clear();
    if (from.starts_with(brand::kSessionAddressPrefix)) {
      auto leader = journal_.get_session(from.substr(brand::kSessionAddressPrefix.size()));
      if (leader) selector = leader->worktree_id.empty() ? leader->cwd : "id:" + leader->worktree_id;
    } else if (rpc_terminal_) {
      bool handled;
      auto terminals = rpc_terminal_->dispatch("terminal.list", json::object(), {}, handled);
      for (const auto& term : terminals.at("terminals")) {
        if (term.at("handle") == from) selector = "id:" + string_field(term, "worktreeId");
      }
    }
  }
  if (selector.empty()) return refuse("not_found", "No current workspace. Select one with --worktree");
  auto workspace = catalog_.find_worktree(selector);
  if (!workspace || !fs::is_directory(string_field(*workspace, "path"))) {
    return refuse("not_found", "The selected workspace is unavailable");
  }
  auto path = string_field(*workspace, "path");
  if (!task.empty()) {
    auto tasks = orch_db_.list_tasks(run);
    for (const auto& row : tasks) {
      if (row.at("taskId") != task) continue;
      if (row.at("status") != "pending" || !row.at("dependsOn").empty()) {
        return refuse("task_conflict", "Choose a pending task without dependencies");
      }
      spec = string_field(row, "body");
      if (title.empty()) title = string_field(row, "title");
      if (spec.empty()) spec = title;
      run = string_field(row, "runId");
      break;
    }
    if (trim(spec).empty() || run.empty()) return refuse("not_found", "No runnable task was found");
  }
  if (title.empty()) title = agent + " worker";
  if (!run.empty()) {
    auto existing = orch_db_.get_run(run);
    if (!existing || existing->at("status") != "active" ||
        canonical_party(string_field(*existing, "coordinatorAddress")) != from) {
      return refuse("run_conflict", "Select an active run owned by this coordinator");
    }
  } else {
    for (const auto& row : orch_db_.list_runs()) {
      if (row.at("status") == "active" && row.at("repoPath") == path &&
          canonical_party(string_field(row, "coordinatorAddress")) == from) {
        run = row.at("runId");
        break;
      }
    }
  }
  orchestration::DispatchContext dispatch;
  dispatch.dispatch_id = string_field(params, "dispatchId", "disp_" + generate_uuid_v4());
  if (dispatch.dispatch_id.empty() || orch_db_.find_dispatch(dispatch.dispatch_id)) {
    return refuse("dispatch_conflict", "Select a new dispatch ID");
  }
  if (run.empty()) {
    auto row = orch_db_.create_run({{"coordinatorAddress", from}, {"repoPath", path}, {"title", title}});
    run = row.at("runId");
  }
  if (task.empty()) {
    auto row = orch_db_.create_task({{"runId", run}, {"title", title}, {"body", spec}});
    task = row.at("taskId");
  }
  dispatch.assignee_orca_session_id = generate_uuid_v4();
  dispatch.assignee_handle = "structured-agent-session-" + dispatch.assignee_orca_session_id;
  dispatch.coordinator_address = from;
  dispatch.slot_id = string_field(params, "slotId", agent);
  dispatch.worktree_id = workspace->at("id");
  dispatch.run_id = run;
  dispatch.task_id = task;
  dispatch.status = "dispatched";
  if (!orch_db_.insert_dispatch(dispatch)) return refuse("dispatch_conflict", "Could not register worker");
  journal_.save_envelope(key, fingerprint, refuse("worker_start_unconfirmed", "Worker launch started. Inspect " +
                                                dispatch.dispatch_id + " before retrying."));
  dock_.notify_dock_changed();

  json launch{{"sessionId", dispatch.assignee_orca_session_id}, {"agent", agent}, {"title", title},
              {"worktree", "id:" + dispatch.worktree_id}, {"prompt", spec},
              {"model", string_field(params, "model")}, {"effort", string_field(params, "effort")},
              {"mode", string_field(params, "mode", "ask")}};
  bool handled;
  auto created = agent_sessions_.dispatch_rpc("agentSession.create", launch, handled);
  json response;
  if (created.contains("error")) {
    response = created;
  } else if (!created.contains("requestId") ||
             created.at("value").at("firstMessage").at("submission").at("dispatchState") != "accepted") {
    response = refuse("worker_start_failed", "Worker did not accept the task. Check its sign-in state.");
  } else {
    response = {{"ok", true}, {"depth", 1}, {"dispatchId", dispatch.dispatch_id}, {"runId", run},
                {"taskId", task}, {"worktreeId", dispatch.worktree_id}, {"status", "dispatched"},
                {"sessionId", dispatch.assignee_orca_session_id}, {"handle", dispatch.assignee_handle},
                {"requestId", created.at("requestId")}, {"orchestrationRequestId", op},
                {"tabId", created.at("tabId")}, {"agent", agent}};
  }
  if (response.contains("error")) {
    auto& error = response["error"];
    error["dispatchId"] = dispatch.dispatch_id;
    orch_db_.update_dispatch_status(dispatch.dispatch_id, "failed", "failed", error.at("message"));
    orch_db_.update_task({{"taskId", task}, {"status", "failed"}});
    dock_.notify_dock_changed();
  }
  journal_.save_envelope(key, fingerprint, response);
  return response;
}

void DaemonApp::settle_worker(const std::string& sid, bool recovering) {
  orchestration::CallerIdentity worker;
  worker.orca_session_id = sid;
  auto d = orch_db_.find_l2_dispatch_for_caller(worker);
  if (!d || !d->is_chat_worker() || (d->status != "pending" && d->status != "dispatched")) return;
  auto latest = journal_.latest_turn(sid);
  auto turn = latest.is_object() ? latest.value("turn", json::object()) : json::object();
  if (!recovering && !turn.contains("outcome") && string_field(turn, "state") != "interrupted") return;
  auto outcome = string_field(turn, "outcome", "interruption");
  bool success = outcome == "success";
  bool cancelled = outcome == "cancellation";
  auto summary = success ? journal_.last_reply(sid) : json(nullptr);
  if (summary.is_null()) {
    auto receipt = journal_.request_status(string_field(turn, "userItemId"), sid);
    auto reason = string_field(receipt, "message");
    summary = reason.empty() ? outcome : reason;
  }
  orch_db_.update_dispatch_status(d->dispatch_id, success || cancelled ? "completed" : "failed",
                                  success ? "succeeded" : cancelled ? "stopped" : "failed", summary);
  orch_db_.update_task({{"taskId", d->task_id}, {"status", success ? "completed" : cancelled ? "stopped" : "failed"}});
  dock_.notify_dock_changed();
}

}  // namespace sunshine::daemon
