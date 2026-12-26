#include "daemon/rpc_server.hpp"

namespace sunshine::daemon {

void RpcSubscriptionTable::add(uint64_t conn_id, const std::string& sub_id, std::function<void()> cancel) {
  std::lock_guard<std::mutex> lk(mu_);
  subs_[conn_id][sub_id] = std::move(cancel);
}

void RpcSubscriptionTable::cancel_sub(uint64_t conn_id, const std::string& sub_id) {
  std::function<void()> fn;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto cit = subs_.find(conn_id);
    if (cit == subs_.end()) return;
    auto sit = cit->second.find(sub_id);
    if (sit == cit->second.end()) return;
    fn = std::move(sit->second);
    cit->second.erase(sit);
  }
  if (fn) fn();
}

void RpcSubscriptionTable::drop_conn(uint64_t conn_id) {
  std::vector<std::function<void()>> cancels;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto cit = subs_.find(conn_id);
    if (cit == subs_.end()) return;
    for (auto& [_, fn] : cit->second) cancels.push_back(std::move(fn));
    subs_.erase(cit);
  }
  for (auto& fn : cancels) {
    if (fn) fn();
  }
}

}  // namespace sunshine::daemon
