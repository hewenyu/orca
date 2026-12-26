#pragma once

#include "common/json_canon.hpp"
#include "orchestration/orchestration_db.hpp"

#include <atomic>
#include <functional>
#include <map>
#include <mutex>
#include <string>
#include <thread>

namespace sunshine::orchestration {

struct PendingApproval {
  std::string approval_id;
  std::string session_id;
  std::string dispatch_id;
  std::string tool_name;
  json request;
  std::function<void(const json&)> answer_cb;
  std::function<bool(const json&)> deliver;
  std::string asked_at;
  std::map<std::string, std::string> decisions;
  std::string title;
  std::string detail;
  bool answering = false;
};

class WorkerDock {
 public:
  explicit WorkerDock(OrchestrationDb& db);
  ~WorkerDock();

  json read(const json& params);
  json result(const json& params);
  json acknowledge(const json& params);
  json keep_open(const std::string& dispatch_id);
  json schedule_auto_close(const std::string& dispatch_id,
                           std::function<void(const std::string&)> on_close,
                           int delay_seconds = 120);

  uint64_t subscribe_dock(std::function<void(const json&)> cb);
  void unsubscribe_dock(uint64_t id);
  void notify_dock_changed();

  // Approvals bridge shared between AgentHookServer, structured adapters, desktop UI, and mobile E2EE.
  void register_approval(const PendingApproval& approval);
  void remove_approval(const std::string& approval_id);
  json list_approvals();
  json approval_frames(const std::string& party);
  void drop_session_prompts(const std::string& session_id);
  json answer_approval(const json& params);
  uint64_t subscribe_approvals(std::function<void(const json&)> cb);
  void unsubscribe_approvals(uint64_t id);

 private:
  json approvals_locked() const;
  OrchestrationDb& db_;
  std::mutex mu_;
  uint64_t next_sub_ = 1;
  std::map<uint64_t, std::function<void(const json&)>> dock_subs_;
  std::map<uint64_t, std::function<void(const json&)>> approval_subs_;
  std::map<std::string, PendingApproval> approvals_;
  std::map<std::string, std::shared_ptr<std::atomic<bool>>> auto_close_cancels_;
};

}  // namespace sunshine::orchestration
