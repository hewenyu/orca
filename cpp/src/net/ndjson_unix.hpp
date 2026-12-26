#pragma once

#include "common/json_canon.hpp"

#include <atomic>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::net {

class NdjsonConn : public std::enable_shared_from_this<NdjsonConn> {
 public:
  explicit NdjsonConn(int fd);
  ~NdjsonConn();
  bool send_json(const json& obj);
  bool send_line(std::string_view line);
  void close();
  bool is_open() const { return open_.load(std::memory_order_acquire); }

 private:
  friend class NdjsonUnixServer;
  int fd_;
  std::atomic<bool> open_{true};
  std::mutex write_mu_;
};

using NdjsonConnPtr = std::shared_ptr<NdjsonConn>;

class NdjsonUnixServer {
 public:
  using MessageHandler = std::function<void(NdjsonConnPtr, const json&)>;
  using CloseHandler = std::function<void(NdjsonConnPtr)>;

  NdjsonUnixServer(std::string socket_path, MessageHandler on_msg, CloseHandler on_close = {});
  ~NdjsonUnixServer();

  bool start();
  void stop();
  const std::string& socket_path() const { return socket_path_; }

 private:
  void accept_loop();
  void client_loop(NdjsonConnPtr conn);

  std::string socket_path_;
  MessageHandler on_msg_;
  CloseHandler on_close_;
  int listen_fd_ = -1;
  std::atomic<bool> running_{false};
  std::thread accept_thread_;
  std::mutex clients_mu_;
  std::vector<std::thread> clients_;
};

class NdjsonUnixClient {
 public:
  explicit NdjsonUnixClient(std::string socket_path);
  ~NdjsonUnixClient();

  bool connect(int timeout_ms = 5000);
  void close();
  bool is_connected() const { return fd_ >= 0; }
  bool send_json(const json& obj);
  std::optional<json> recv_json(int timeout_ms = 30000);

 private:
  std::string socket_path_;
  int fd_ = -1;
  std::string buf_;
  std::mutex write_mu_;
};

}  // namespace sunshine::net
