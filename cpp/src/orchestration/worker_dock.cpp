#include "orchestration/worker_dock.hpp"

#include "common/uuid.hpp"

#include <chrono>
#include <vector>

namespace sunshine::orchestration {

WorkerDock::WorkerDock(OrchestrationDb& db) : db_(db) {}

WorkerDock::~WorkerDock() {
  std::lock_guard<std::mutex> lk(mu_);
  for (auto& [_, flag] : auto_close_cancels_) flag->store(true);
  auto_close_cancels_.clear();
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
    auto& stored = approvals_[approval.approval_id] = approval;
    stored.asked_at = now_iso8601_utc();
    if (stored.answer_cb && stored.decisions.empty()) {
      stored.decisions = {{"allow", "allow"}, {"deny", "deny"}};
    }
    event = approvals_locked();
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
    event = approvals_locked();
    for (const auto& [_, cb] : approval_subs_) cbs.push_back(cb);
  }
  for (const auto& cb : cbs) {
    if (cb) cb(event);
  }
}

json WorkerDock::list_approvals() {
  std::lock_guard lock(mu_);
  return approvals_locked();
}

json WorkerDock::approvals_locked() const {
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

void WorkerDock::drop_session_prompts(const std::string& session_id) {
  std::vector<std::string> ids;
  {
    std::lock_guard lock(mu_);
    for (const auto& [id, approval] : approvals_) {
      if (approval.session_id == session_id && approval.deliver) ids.push_back(id);
    }
  }
  for (const auto& id : ids) remove_approval(id);
}

json WorkerDock::answer_approval(const json& params) {
  std::string aid = params.value("approvalId", params.value("prompt", ""));
  PendingApproval pa;
  {
    std::lock_guard lock(mu_);
    auto it = approvals_.find(aid);
    if (it == approvals_.end() || it->second.answering ||
        (params.contains("sessionId") && params["sessionId"] != it->second.session_id)) {
      return {{"ok", false}, {"error", {{"code", "not_found"}, {"message", "Pending approval not found"}}}};
    }
    it->second.answering = true;
    pa = it->second;
  }
  auto answer = params;
  auto dispatch = params.value("dispatch", "");
  auto decision = params.value("decision", "");
  bool accepted = !params.contains("prompt") && !params.contains("dispatch");
  try {
    if (!dispatch.empty() && pa.decisions.contains(decision)) {
      auto context = db_.find_dispatch(dispatch);
      accepted = context && context->status == "dispatched" && !pa.session_id.empty() &&
                 context->assignee_orca_session_id == pa.session_id &&
                 (pa.dispatch_id.empty() || pa.dispatch_id == dispatch);
      answer["selectedOptionId"] = pa.decisions.at(decision);
      if (params.contains("reason")) answer["feedback"] = params["reason"];
    }
    if (accepted && pa.deliver) accepted = pa.deliver(answer);
    else if (accepted && pa.answer_cb) pa.answer_cb(answer);
  } catch (const std::exception&) {
    accepted = false;
  }
  if (!accepted) {
    std::lock_guard lock(mu_);
    auto it = approvals_.find(aid);
    if (it != approvals_.end()) it->second.answering = false;
    return {{"ok", false}, {"error", {{"code", "invalid_answer"}, {"message", "Invalid or stale agent response"}}}};
  }
  remove_approval(aid);
  return {{"ok", true}, {"approvalId", aid}, {"dispatchId", dispatch}, {"decision", decision}};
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
