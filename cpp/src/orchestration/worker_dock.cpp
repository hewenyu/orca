#include "orchestration/worker_dock.hpp"

#include <chrono>
#include <vector>

namespace sunshine::orchestration {

WorkerDock::WorkerDock(OrchestrationDb& db) : db_(db) {}

WorkerDock::~WorkerDock() {
  std::lock_guard<std::mutex> lk(mu_);
  for (auto& [_, flag] : auto_close_cancels_) flag->store(true);
  auto_close_cancels_.clear();
}

json WorkerDock::read(const json& params) {
  int64_t since = params.value("sinceRevision", int64_t{0});
  return db_.read_worker_dock(since);
}

json WorkerDock::result(const json& params) {
  std::string dispatch_id = params.value("dispatchId", "");
  auto d = db_.find_dispatch(dispatch_id);
  if (!d) {
    return json{{"error", {{"code", "not_found"}, {"message", "Dispatch not found"}}}};
  }
  return json{
      {"dispatchId", d->dispatch_id},
      {"status", d->status},
      {"outcome", d->outcome},
      {"summary", d->summary},
      {"worktreeId", d->worktree_id},
      {"sessionId", d->assignee_orca_session_id},
      {"handle", d->assignee_handle},
  };
}

json WorkerDock::acknowledge(const json& params) {
  std::string dispatch_id = params.value("dispatchId", "");
  db_.acknowledge_worker_dock(dispatch_id);
  notify_dock_changed();
  return json{{"ok", true}, {"dispatchId", dispatch_id}, {"revision", db_.worker_dock_revision()}};
}

json WorkerDock::keep_open(const std::string& dispatch_id) {
  std::lock_guard<std::mutex> lk(mu_);
  auto it = auto_close_cancels_.find(dispatch_id);
  if (it != auto_close_cancels_.end()) {
    it->second->store(true);
    auto_close_cancels_.erase(it);
  }
  return json{{"ok", true}, {"dispatchId", dispatch_id}, {"keptOpen", true}};
}

json WorkerDock::schedule_auto_close(const std::string& dispatch_id,
                                     std::function<void(const std::string&)> on_close,
                                     int delay_seconds) {
  auto cancel = std::make_shared<std::atomic<bool>>(false);
  {
    std::lock_guard<std::mutex> lk(mu_);
    if (auto it = auto_close_cancels_.find(dispatch_id); it != auto_close_cancels_.end()) {
      it->second->store(true);
    }
    auto_close_cancels_[dispatch_id] = cancel;
  }
  std::thread([cancel, dispatch_id, on_close, delay_seconds]() {
    for (int i = 0; i < delay_seconds * 10; ++i) {
      if (cancel->load()) return;
      std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }
    if (!cancel->load() && on_close) on_close(dispatch_id);
  }).detach();
  return json{{"ok", true}, {"dispatchId", dispatch_id}, {"autoCloseSeconds", delay_seconds}};
}

uint64_t WorkerDock::subscribe_dock(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lk(mu_);
  uint64_t id = next_sub_++;
  dock_subs_[id] = std::move(cb);
  return id;
}

void WorkerDock::unsubscribe_dock(uint64_t id) {
  std::lock_guard<std::mutex> lk(mu_);
  dock_subs_.erase(id);
}

void WorkerDock::notify_dock_changed() {
  json snap = db_.read_worker_dock(0);
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lk(mu_);
    for (const auto& [_, cb] : dock_subs_) cbs.push_back(cb);
  }
  for (const auto& cb : cbs) {
    if (cb) cb(snap);
  }
}

void WorkerDock::register_approval(const PendingApproval& approval) {
  json event;
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lk(mu_);
    approvals_[approval.approval_id] = approval;
    event = list_approvals();
    for (const auto& [_, cb] : approval_subs_) cbs.push_back(cb);
  }
  for (const auto& cb : cbs) {
    if (cb) cb(event);
  }
}

void WorkerDock::remove_approval(const std::string& approval_id) {
  json event;
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lk(mu_);
    approvals_.erase(approval_id);
    event = json{{"approvals", json::array()}};
    for (const auto& [_, a] : approvals_) {
      event["approvals"].push_back(json{
          {"approvalId", a.approval_id},
          {"sessionId", a.session_id},
          {"dispatchId", a.dispatch_id},
          {"toolName", a.tool_name},
          {"request", a.request},
      });
    }
    for (const auto& [_, cb] : approval_subs_) cbs.push_back(cb);
  }
  for (const auto& cb : cbs) {
    if (cb) cb(event);
  }
}

json WorkerDock::list_approvals() {
  json arr = json::array();
  for (const auto& [_, a] : approvals_) {
    arr.push_back(json{
        {"approvalId", a.approval_id},
        {"sessionId", a.session_id},
        {"dispatchId", a.dispatch_id},
        {"toolName", a.tool_name},
        {"request", a.request},
    });
  }
  return json{{"approvals", arr}};
}

json WorkerDock::answer_approval(const json& params) {
  std::string aid = params.value("approvalId", "");
  PendingApproval pa;
  bool found = false;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = approvals_.find(aid);
    if (it != approvals_.end()) {
      pa = std::move(it->second);
      approvals_.erase(it);
      found = true;
    }
  }
  if (!found) {
    return json{{"ok", false}, {"error", {{"code", "not_found"}, {"message", "Pending approval not found"}}}};
  }
  if (pa.answer_cb) pa.answer_cb(params);
  remove_approval(aid);
  return json{{"ok", true}, {"approvalId", aid}};
}

uint64_t WorkerDock::subscribe_approvals(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lk(mu_);
  uint64_t id = next_sub_++;
  approval_subs_[id] = std::move(cb);
  return id;
}

void WorkerDock::unsubscribe_approvals(uint64_t id) {
  std::lock_guard<std::mutex> lk(mu_);
  approval_subs_.erase(id);
}

}  // namespace sunshine::orchestration
