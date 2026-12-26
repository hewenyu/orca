#pragma once

#include "common/json_canon.hpp"

#include <atomic>
#include <condition_variable>
#include <functional>
#include <map>
#include <mutex>
#include <optional>
#include <string>
#include <thread>

namespace sunshine::pty {

// Thread-safe RPC + event client talking to sunshined --pty-host over <profile>/daemon/pty.sock.
class PtyClient {
 public:
  using EventCallback = std::function<void(const json& ev)>;

  explicit PtyClient(std::string profile_dir);
  ~PtyClient();

  bool ensure_connected(int timeout_ms = 5000);
  void disconnect();
  bool is_connected() const { return connected_.load(std::memory_order_acquire); }
  const std::string& profile_dir() const { return profile_dir_; }

  std::optional<json> request(const std::string& cmd, const json& params = json::object(),
                              int timeout_ms = 10000);
  void set_event_callback(EventCallback cb);

 private:
  bool spawn_detached_host();
  void reader_loop(int fd);
  bool connect_locked(int timeout_ms);
  void disconnect_locked();
  void cancel_pending();

  std::string profile_dir_;
  std::string token_;
  int fd_ = -1;
  std::atomic<bool> connected_{false};
  std::atomic<bool> stopping_{false};
  std::atomic<uint64_t> next_id_{1};
  std::mutex connection_mu_;
  std::mutex wait_mu_;
  std::condition_variable wait_cv_;
  std::map<std::string, std::optional<json>> replies_;
  std::mutex cb_mu_;
  EventCallback event_cb_;
  std::thread reader_;
};

}  // namespace sunshine::pty
