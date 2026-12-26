#pragma once

#include "net/event_loop.hpp"

#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::net {

struct HttpRequest {
  std::string method;
  std::string target;  // path + optional query
  std::string path;
  std::map<std::string, std::string> headers;  // lower-cased header names
  std::string body;
  std::string remote_ip;
  std::string local_ip;
  uint16_t remote_port = 0;
  uint16_t local_port = 0;

  bool has_header(const std::string& lower_name) const {
    return headers.find(lower_name) != headers.end();
  }
  std::string header(const std::string& lower_name) const {
    auto it = headers.find(lower_name);
    return it == headers.end() ? "" : it->second;
  }
};

struct HttpResponse {
  int status = 200;
  std::string content_type = "application/json";
  std::map<std::string, std::string> headers;
  std::string body;
};

class WsConnection : public std::enable_shared_from_this<WsConnection> {
 public:
  using Id = uint64_t;
  WsConnection(Id id, int fd, std::string path, std::string remote_ip, std::string local_ip);
  ~WsConnection();

  Id id() const { return id_; }
  const std::string& path() const { return path_; }
  const std::string& remote_ip() const { return remote_ip_; }
  const std::string& local_ip() const { return local_ip_; }
  bool is_open() const { return open_.load(std::memory_order_acquire); }

  bool send_text(const std::string& payload);
  bool send_binary(const uint8_t* data, size_t len);
  bool send_binary(const std::vector<uint8_t>& data) { return send_binary(data.data(), data.size()); }
  bool send_ping();
  void close(uint16_t code = 1000, const std::string& reason = "");

  void set_context(std::shared_ptr<void> ctx);
  std::shared_ptr<void> get_context() const;

 private:
  friend class HttpWsServer;
  bool send_frame(uint8_t opcode, const uint8_t* data, size_t len);
  void shutdown_fd();

  Id id_;
  int fd_;
  std::string path_;
  std::string remote_ip_;
  std::string local_ip_;
  std::atomic<bool> open_{true};
  std::atomic<bool> awaiting_pong_{false};
  std::mutex write_mu_;
  mutable std::mutex ctx_mu_;
  std::shared_ptr<void> ctx_;
};

using WsConnectionPtr = std::shared_ptr<WsConnection>;

struct HttpWsConfig {
  std::string bind_ip = "127.0.0.1";
  uint16_t port = 0;
  size_t max_ws_connections = 128;
  size_t max_ws_frame_bytes = 8 * 1024 * 1024 + 64;
  size_t max_http_body_bytes = 4 * 1024 * 1024;
  int ping_interval_ms = 15000;
  bool accept_private_peers_only = false;

  // Returns true if handled; otherwise server checks WS upgrade or returns 404.
  std::function<std::optional<HttpResponse>(const HttpRequest&)> http_handler;
  // Returns HTTP status (200 to allow upgrade, 401/403/404 to refuse).
  std::function<int(const HttpRequest&)> ws_verify;
  std::function<void(WsConnectionPtr)> on_ws_open;
  std::function<void(WsConnectionPtr, bool is_binary, std::string payload)> on_ws_message;
  std::function<void(WsConnectionPtr, uint16_t code)> on_ws_close;
  // Optional TCP filter called immediately after accept() before reading HTTP bytes.
  std::function<bool(const std::string& remote_ip)> tcp_accept_filter;
};

class HttpWsServer {
 public:
  explicit HttpWsServer(HttpWsConfig cfg);
  ~HttpWsServer();

  bool start();
  void stop(uint16_t ws_close_code = 1012);
  bool running() const { return running_.load(std::memory_order_acquire); }
  uint16_t bound_port() const { return bound_port_; }
  std::string bound_ip() const { return cfg_.bind_ip; }
  void close_all(uint16_t code = 1012);

 private:
  void accept_loop();
  void ping_loop();
  void handle_client(int fd, std::string remote_ip, uint16_t remote_port,
                     std::string local_ip, uint16_t local_port);
  void serve_ws(WsConnectionPtr conn, std::string initial_buf);

  HttpWsConfig cfg_;
  int listen_fd_ = -1;
  uint16_t bound_port_ = 0;
  std::atomic<bool> running_{false};
  std::atomic<uint64_t> next_conn_id_{1};
  std::thread accept_thread_;
  std::thread ping_thread_;
  std::mutex conns_mu_;
  std::map<WsConnection::Id, WsConnectionPtr> conns_;
  std::mutex client_threads_mu_;
  std::vector<std::thread> client_threads_;
};

// Shared strict guard for /local-health and /local-ws.
// Returns 404 (no desktop token), 403 (non-127.0.0.1 or Origin present), 401 (bad bearer), or 200.
int verify_local_desktop_request(const HttpRequest& req, const std::string& expected_bearer_token);

// Minimal IPv4 classifier for LAN/loopback/link-local/CGNAT private peer enforcement.
bool is_non_public_ipv4(const std::string& ip);

}  // namespace sunshine::net
