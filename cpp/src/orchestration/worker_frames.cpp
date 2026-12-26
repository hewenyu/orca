#include "orchestration/worker_dock.hpp"

#include "common/brand.hpp"

#include <algorithm>

namespace sunshine::orchestration {
namespace {

std::string address(std::string value) {
  if (value.starts_with(brand::kLegacySessionAddressPrefix)) {
    return std::string(brand::kSessionAddressPrefix) + value.substr(brand::kLegacySessionAddressPrefix.size());
  }
  return value;
}

std::string settlement(const json& row) {
  return row.at("dispatchId").get<std::string>() + ":" + std::to_string(row.at("updatedAt").get<int64_t>()) +
         ":" + row.value("outcome", "");
}

std::string worker_state(const std::string& status) {
  if (status == "pending") return "starting";
  if (status == "dispatched") return "running";
  if (status == "completed") return "idle";
  if (status == "failed" || status == "circuit_broken") return "failed";
  return "unavailable";
}

}  // namespace

json WorkerDock::read(const json& params) {
  auto facts = db_.read_worker_dock(params.value("sinceRevision", int64_t{0}));
  auto party = address(params.value("party", ""));
  bool current = params.value("currentOnly", false);
  if (!party.empty()) {
    auto& workers = facts["workers"];
    for (auto it = workers.begin(); it != workers.end();) {
      if (address(it->value("coordinatorAddress", "")) != party) it = workers.erase(it);
      else ++it;
    }
  }
  json rows = json::array(), identities = json::array();
  for (const auto& worker : facts["workers"]) {
    auto state = worker_state(worker.at("status"));
    bool active = state == "running" || state == "starting";
    if (current && !active && (state == "idle" || worker.at("acked") == true)) continue;
    auto id = worker.at("dispatchId").get<std::string>();
    auto title = worker.value("taskId", "");
    if (title.empty()) title = id;
    auto name = worker.value("slotId", "");
    if (name.empty()) name = title;
    json row{{"id", id}, {"kind", "worker"}, {"dispatchId", id}, {"state", state},
             {"changedAt", worker.at("updatedAt")}, {"ownerActionsAvailable", true},
             {"settlement", active ? json(nullptr) : json(settlement(worker))}};
    identities.push_back(row);
    row.update(json{{"source", worker.at("runId")}, {"name", name}, {"title", title}, {"model", nullptr},
                    {"startedAt", worker.at("createdAt")}, {"reason", state == "failed" ? worker.at("summary") : json(nullptr)},
                    {"resultId", active ? json(nullptr) : json(id)}, {"stoppable", active}});
    rows.push_back(std::move(row));
  }
  facts.update(json{{"rows", rows}, {"identities", identities}, {"anchor", nullptr}, {"expired", false}});
  if (current) facts["currentOnly"] = true;
  return facts;
}

json WorkerDock::result(const json& params) {
  auto id = params.value("dispatch", params.value("dispatchId", ""));
  auto snapshot = read({{"party", params.value("party", "")}});
  for (auto& worker : snapshot.at("workers")) {
    if (worker.at("dispatchId") != id) continue;
    auto name = worker.value("slotId", "");
    auto title = worker.value("taskId", "");
    worker.update(json{{"id", id}, {"name", name.empty() ? id : name}, {"title", title.empty() ? id : title},
                       {"body", worker.at("summary")}, {"at", worker.at("updatedAt")},
                       {"settlement", settlement(worker)}, {"acknowledged", worker.at("acked")},
                       {"workspaceId", worker.at("worktreeId")}, {"report", worker.at("outcome") == "succeeded"}});
    return worker;
  }
  return {{"error", {{"code", "not_found"}, {"message", "Dispatch not found"}}}};
}

json WorkerDock::acknowledge(const json& params) {
  auto requests = params.value("settlements", json::array());
  auto id = params.value("dispatchId", "");
  bool legacy = !params.contains("settlements") && !id.empty();
  if (legacy) requests.push_back({{"dispatchId", id}});
  if (!requests.is_array() || requests.empty() || requests.size() > 1000) {
    return {{"error", {{"code", "invalid_argument"}, {"message", "Select the results to acknowledge"}}}};
  }
  auto party = address(params.value("party", ""));
  auto facts = db_.read_worker_dock();
  std::map<std::string, const json*> by_id;
  for (const auto& row : facts.at("workers")) {
    if (party.empty() || address(row.value("coordinatorAddress", "")) == party) by_id[row.at("dispatchId")] = &row;
  }
  std::map<std::string, int64_t> selected;
  for (const auto& request : requests) {
    auto it = by_id.find(request.value("dispatchId", ""));
    if (it == by_id.end() || (!legacy && settlement(*it->second) != request.value("settlement", ""))) {
      return {{"error", {{"code", "dispatch_inactive"}, {"message", "The worker result has changed"}}}};
    }
    selected[it->first] = it->second->at("updatedAt");
  }
  bool ack = params.value("acknowledged", true);
  if (!db_.acknowledge_worker_dock(selected, ack)) {
    return {{"error", {{"code", "dispatch_inactive"}, {"message", "Refresh the failed worker results"}}}};
  }
  notify_dock_changed();
  return {{"ok", true}, {"acknowledged", ack}, {"dispatchId", id}, {"revision", db_.worker_dock_revision()}};
}

json WorkerDock::approval_frames(const std::string& party) {
  json frames = json::array({json{{"type", "begin"}}});
  std::vector<PendingApproval> pending;
  {
    std::lock_guard lock(mu_);
    for (const auto& [_, entry] : approvals_) {
      if (!entry.session_id.empty() && !entry.decisions.empty()) pending.push_back(entry);
    }
  }
  for (const auto& entry : pending) {
    CallerIdentity caller;
    caller.orca_session_id = entry.session_id;
    auto owner = db_.find_l2_dispatch_for_caller(caller);
    if (!owner || owner->status != "dispatched" || address(owner->coordinator_address) != address(party) ||
        (!entry.dispatch_id.empty() && entry.dispatch_id != owner->dispatch_id)) continue;
    const auto& id = owner->dispatch_id;
    auto actions = json::array();
    for (const auto* action : {"allow", "deny"}) {
      if (entry.decisions.contains(action)) actions.push_back(action);
    }
    json approval{{"v", 1}, {"state", "open"}, {"approvalId", entry.approval_id},
                  {"worker", {{"handle", owner->assignee_handle}, {"dispatchId", id}, {"taskId", owner->task_id}}},
                  {"summary", {{"title", entry.title.empty() ? entry.tool_name : entry.title}, {"tool", entry.tool_name},
                               {"detail", entry.detail.empty() ? json(nullptr) : json(entry.detail)}, {"reason", nullptr}}},
                  {"allowedActions", actions}};
    if (entry.decisions.contains("allowForSession")) approval["allowForSession"] = true;
    json worker{{"partyKey", "dispatch:" + id}, {"role", "worker"}, {"status", "waiting"},
                {"label", owner->slot_id.empty() ? id : owner->slot_id}, {"agentKind", "worker"},
                {"task", {{"title", owner->task_id}, {"state", owner->status}}}};
    frames.push_back({{"type", "approval"}, {"entry", {{"approval", approval}, {"at", entry.asked_at}, {"worker", worker}}}});
  }
  frames.push_back({{"type", "complete"}});
  return frames;
}

}  // namespace sunshine::orchestration
