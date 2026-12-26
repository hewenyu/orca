#pragma once

#include "common/json_canon.hpp"
#include "orchestration/orchestration_db.hpp"
#include "orchestration/personal_service.hpp"
#include "orchestration/two_layer_guard.hpp"
#include "orchestration/worker_dock.hpp"

#include <functional>
#include <string>

namespace sunshine::orchestration {

struct OrchestrationHooks {
  std::function<json(const json&, const CallerIdentity&)> start_worker;
  // Delivers mail-notice into a structured agent chat journal when targeting sunshine_session_id:/orca_session_id:.
  std::function<bool(const std::string& session_id, const json& mail_notice)> deliver_chat_mail;
  // Stops a worker process/terminal when workerDockStop / workerStop is called.
  std::function<bool(const DispatchContext& ctx)> stop_worker;
  // Resolves where a party (session id or terminal handle) lives.
  std::function<json(const std::string& party)> locate_party;
};

class RpcOrchestration {
 public:
  RpcOrchestration(OrchestrationDb& db,
                   TwoLayerGuard& guard,
                   PersonalService& personal,
                   WorkerDock& dock);

  void set_hooks(OrchestrationHooks hooks) { hooks_ = std::move(hooks); }

  json dispatch_rpc(const std::string& method,
                    const json& params,
                    const CallerIdentity& caller,
                    bool& handled);

 private:
  OrchestrationDb& db_;
  TwoLayerGuard& guard_;
  PersonalService& personal_;
  WorkerDock& dock_;
  OrchestrationHooks hooks_;
};

}  // namespace sunshine::orchestration
