#pragma once

#include "common/json_canon.hpp"
#include "orchestration/orchestration_db.hpp"

#include <string>

namespace sunshine::orchestration {

struct GuardVerdict {
  bool allowed = true;
  std::string error_code;
  std::string message;
};

class TwoLayerGuard {
 public:
  explicit TwoLayerGuard(OrchestrationDb& db) : db_(db) {}

  GuardVerdict check_rpc(const std::string& method,
                         const json& params,
                         const CallerIdentity& caller) const;

 private:
  static bool is_coordinator_target(const DispatchContext& l2, const std::string& target);

  OrchestrationDb& db_;
};

}  // namespace sunshine::orchestration
