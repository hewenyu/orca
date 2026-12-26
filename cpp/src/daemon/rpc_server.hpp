#pragma once

#include "common/json_canon.hpp"
#include "orchestration/orchestration_db.hpp"

#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <mutex>
#include <string>
#include <vector>

namespace sunshine::daemon {

using EventSink = std::function<void(const std::string& sub_id, const json& event)>;
using BinarySink = std::function<void(const std::vector<uint8_t>& frame)>;

struct RpcContext {
  uint64_t conn_id = 0;
  bool is_mobile = false;
  orchestration::CallerIdentity caller;
  EventSink emit_event;
  BinarySink send_binary;
  std::atomic<bool>* cancel_flag = nullptr;
};

class RpcSubscriptionTable {
 public:
  void add(uint64_t conn_id, const std::string& sub_id, std::function<void()> cancel);
  void cancel_sub(uint64_t conn_id, const std::string& sub_id);
  void drop_conn(uint64_t conn_id);

 private:
  std::mutex mu_;
  std::map<uint64_t, std::map<std::string, std::function<void()>>> subs_;
};

}  // namespace sunshine::daemon
