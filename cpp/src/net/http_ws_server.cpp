#include "net/http_ws_server.hpp"

#include "common/json_canon.hpp"
#include "common/log.hpp"
#include "crypto/crypto.hpp"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

#include <algorithm>
#include <cctype>
#include <cstring>

namespace sunshine::net {

namespace {

constexpr std::string_view kWsGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

std::string to_lower(std::string_view s) {
  std::string out;
  out.reserve(s.size());
  for (char c : s) out.push_back(static_cast<char>(std::tolower(static_cast<unsigned char>(c))));
  return out;
}

const char* reason_phrase(int status) {
  switch (status) {
    case 101: return "Switching Protocols";
    case 200: return "OK";
    case 400: return "Bad Request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not Found";
    case 413: return "Payload Too Large";
    case 500: return "Internal Server Error";
    case 503: return "Service Unavailable";
    default: return "OK";
  }
}

bool write_all(int fd, const uint8_t* data, size_t len) {
  size_t off = 0;
  while (off < len) {
    ssize_t n = send(fd, data + off, len - off,
#ifdef MSG_NOSIGNAL
                     MSG_NOSIGNAL
#else
                     0
#endif
    );
    if (n > 0) {
      off += static_cast<size_t>(n);
    } else if (n < 0 && errno == EINTR) {
      continue;
    } else {
      return false;
    }
  }
  return true;
}

bool send_http_response(int fd, const HttpResponse& resp) {
  std::string out = "HTTP/1.1 " + std::to_string(resp.status) + " " + reason_phrase(resp.status) + "\r\n";
  bool has_cache = false;
  bool has_ct = false;
  for (const auto& [k, v] : resp.headers) {
    std::string lk = to_lower(k);
    if (lk == "cache-control") has_cache = true;
    if (lk == "content-type") has_ct = true;
    out += k + ": " + v + "\r\n";
  }
  if (!has_cache) out += "Cache-Control: no-store\r\n";
  if (!has_ct && !resp.body.empty()) out += "Content-Type: " + resp.content_type + "\r\n";
  out += "Content-Length: " + std::to_string(resp.body.size()) + "\r\n";
  out += "Connection: close\r\n\r\n";
  out += resp.body;
  return write_all(fd, reinterpret_cast<const uint8_t*>(out.data()), out.size());
}

std::string ip_to_str(const struct sockaddr_storage& ss, uint16_t* port_out) {
  char buf[INET6_ADDRSTRLEN]{};
  if (ss.ss_family == AF_INET) {
    const auto* s4 = reinterpret_cast<const struct sockaddr_in*>(&ss);
    inet_ntop(AF_INET, &s4->sin_addr, buf, sizeof(buf));
    if (port_out) *port_out = ntohs(s4->sin_port);
    return std::string(buf);
  }
  if (ss.ss_family == AF_INET6) {
    const auto* s6 = reinterpret_cast<const struct sockaddr_in6*>(&ss);
    inet_ntop(AF_INET6, &s6->sin6_addr, buf, sizeof(buf));
    if (port_out) *port_out = ntohs(s6->sin6_port);
    return std::string(buf);
  }
  return "";
}

bool read_http_request(int fd, HttpRequest& req, std::string& leftover, size_t max_body) {
  std::string buf;
  char tmp[4096];
  size_t header_end = std::string::npos;
  while (header_end == std::string::npos) {
    struct pollfd pfd{fd, POLLIN, 0};
    int pr = poll(&pfd, 1, 10000);
    if (pr <= 0) return false;
    ssize_t n = recv(fd, tmp, sizeof(tmp), 0);
    if (n <= 0) return false;
    buf.append(tmp, static_cast<size_t>(n));
    if (buf.size() > 65536) return false;
    header_end = buf.find("\r\n\r\n");
  }
  std::string head = buf.substr(0, header_end);
  leftover = buf.substr(header_end + 4);

  size_t line_end = head.find("\r\n");
  std::string req_line = (line_end == std::string::npos) ? head : head.substr(0, line_end);
  size_t sp1 = req_line.find(' ');
  size_t sp2 = (sp1 == std::string::npos) ? std::string::npos : req_line.find(' ', sp1 + 1);
  if (sp1 == std::string::npos || sp2 == std::string::npos) return false;
  req.method = req_line.substr(0, sp1);
  req.target = req_line.substr(sp1 + 1, sp2 - sp1 - 1);
  size_t q = req.target.find('?');
  req.path = (q == std::string::npos) ? req.target : req.target.substr(0, q);

  size_t pos = (line_end == std::string::npos) ? head.size() : line_end + 2;
  while (pos < head.size()) {
    size_t next = head.find("\r\n", pos);
    std::string line = (next == std::string::npos) ? head.substr(pos) : head.substr(pos, next - pos);
    size_t col = line.find(':');
    if (col != std::string::npos) {
      std::string k = to_lower(trim(line.substr(0, col)));
      std::string v = trim(line.substr(col + 1));
      req.headers[k] = v;
    }
    if (next == std::string::npos) break;
    pos = next + 2;
  }

  size_t content_len = 0;
  if (req.has_header("content-length")) {
    try {
      content_len = std::stoull(req.header("content-length"));
    } catch (...) {
      return false;
    }
    if (content_len > max_body) return false;
  }
  while (leftover.size() < content_len) {
    struct pollfd pfd{fd, POLLIN, 0};
    int pr = poll(&pfd, 1, 5000);
    if (pr <= 0) return false;
    ssize_t n = recv(fd, tmp, sizeof(tmp), 0);
    if (n <= 0) return false;
    leftover.append(tmp, static_cast<size_t>(n));
  }
  if (content_len > 0) {
    req.body = leftover.substr(0, content_len);
    leftover.erase(0, content_len);
  }
  return true;
}

std::string ws_accept_key(std::string_view client_key) {
  std::string combined;
  combined.reserve(client_key.size() + kWsGuid.size());
  combined.append(client_key);
  combined.append(kWsGuid);
  auto digest = crypto::sha1(
      std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(combined.data()), combined.size()));
  return crypto::base64_encode(digest);
}

bool read_bytes_from_stream(int fd, std::string& buf, size_t need, std::atomic<bool>& open,
                            std::string& out, int timeout_ms = 500) {
  while (buf.size() < need) {
    if (!open.load(std::memory_order_acquire)) return false;
    struct pollfd pfd{fd, POLLIN, 0};
    int pr = poll(&pfd, 1, timeout_ms);
    if (pr == 0) continue;
    if (pr < 0) {
      if (errno == EINTR) continue;
      return false;
    }
    char tmp[16384];
    ssize_t n = recv(fd, tmp, sizeof(tmp), 0);
    if (n > 0) {
      buf.append(tmp, static_cast<size_t>(n));
    } else if (n == 0) {
      return false;
    } else if (errno == EINTR || errno == EAGAIN || errno == EWOULDBLOCK) {
      continue;
    } else {
      return false;
    }
  }
  out.assign(buf.data(), need);
  buf.erase(0, need);
  return true;
}

}  // namespace

WsConnection::WsConnection(Id id, int fd, std::string path, std::string remote_ip, std::string local_ip)
    : id_(id), fd_(fd), path_(std::move(path)), remote_ip_(std::move(remote_ip)), local_ip_(std::move(local_ip)) {}

WsConnection::~WsConnection() {
  shutdown_fd();
}

void WsConnection::shutdown_fd() {
  std::lock_guard<std::mutex> lock(write_mu_);
  open_.store(false, std::memory_order_release);
  if (fd_ >= 0) {
    ::shutdown(fd_, SHUT_RDWR);
    ::close(fd_);
    fd_ = -1;
  }
}

bool WsConnection::send_frame(uint8_t opcode, const uint8_t* data, size_t len) {
  std::lock_guard<std::mutex> lock(write_mu_);
  if (!open_.load(std::memory_order_acquire) || fd_ < 0) return false;
  uint8_t hdr[10];
  size_t hlen = 0;
  hdr[0] = uint8_t(0x80 | (opcode & 0x0f));
  if (len <= 125) {
    hdr[1] = static_cast<uint8_t>(len);
    hlen = 2;
  } else if (len <= 65535) {
    hdr[1] = 126;
    hdr[2] = uint8_t((len >> 8) & 0xff);
    hdr[3] = uint8_t(len & 0xff);
    hlen = 4;
  } else {
    hdr[1] = 127;
    uint64_t l64 = static_cast<uint64_t>(len);
    for (int i = 0; i < 8; ++i) hdr[2 + i] = uint8_t((l64 >> (56 - i * 8)) & 0xff);
    hlen = 10;
  }
  if (!write_all(fd_, hdr, hlen)) {
    open_.store(false, std::memory_order_release);
    return false;
  }
  if (len > 0 && !write_all(fd_, data, len)) {
    open_.store(false, std::memory_order_release);
    return false;
  }
  return true;
}

bool WsConnection::send_text(const std::string& payload) {
  return send_frame(0x1, reinterpret_cast<const uint8_t*>(payload.data()), payload.size());
}

bool WsConnection::send_binary(const uint8_t* data, size_t len) {
  return send_frame(0x2, data, len);
}

bool WsConnection::send_ping() {
  if (awaiting_pong_.exchange(true)) {
    close(1011, "Ping timeout");
    return false;
  }
  return send_frame(0x9, nullptr, 0);
}

void WsConnection::close(uint16_t code, const std::string& reason) {
  if (!open_.exchange(false, std::memory_order_acq_rel)) return;
  std::vector<uint8_t> payload;
  payload.push_back(uint8_t((code >> 8) & 0xff));
  payload.push_back(uint8_t(code & 0xff));
  size_t rlen = std::min<size_t>(reason.size(), 120);
  payload.insert(payload.end(), reason.begin(), reason.begin() + static_cast<ptrdiff_t>(rlen));
  {
    std::lock_guard<std::mutex> lock(write_mu_);
    if (fd_ >= 0) {
      uint8_t hdr[2] = {0x88, static_cast<uint8_t>(payload.size())};
      (void)write_all(fd_, hdr, 2);
      (void)write_all(fd_, payload.data(), payload.size());
      ::shutdown(fd_, SHUT_RDWR);
      ::close(fd_);
      fd_ = -1;
    }
  }
}

void WsConnection::set_context(std::shared_ptr<void> ctx) {
  std::lock_guard<std::mutex> lock(ctx_mu_);
  ctx_ = std::move(ctx);
}

std::shared_ptr<void> WsConnection::get_context() const {
  std::lock_guard<std::mutex> lock(ctx_mu_);
  return ctx_;
}

HttpWsServer::HttpWsServer(HttpWsConfig cfg) : cfg_(std::move(cfg)) {}

HttpWsServer::~HttpWsServer() {
  stop(1012);
}

bool HttpWsServer::start() {
  if (running_.load()) return true;
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  int yes = 1;
  setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));

  struct sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(cfg_.port);
  if (inet_pton(AF_INET, cfg_.bind_ip.c_str(), &addr.sin_addr) != 1) {
    ::close(fd);
    return false;
  }
  if (bind(fd, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) != 0) {
    ::close(fd);
    return false;
  }
  if (listen(fd, 128) != 0) {
    ::close(fd);
    return false;
  }
  struct sockaddr_in bound{};
  socklen_t blen = sizeof(bound);
  if (getsockname(fd, reinterpret_cast<struct sockaddr*>(&bound), &blen) == 0) {
    bound_port_ = ntohs(bound.sin_port);
  }
  listen_fd_ = fd;
  running_.store(true, std::memory_order_release);
  accept_thread_ = std::thread([this] { accept_loop(); });
  ping_thread_ = std::thread([this] { ping_loop(); });
  return true;
}

void HttpWsServer::close_all(uint16_t code) {
  std::vector<WsConnectionPtr> list;
  {
    std::lock_guard<std::mutex> lock(conns_mu_);
    for (auto& [_, c] : conns_) list.push_back(c);
  }
  for (auto& c : list) c->close(code, "Server closing");
}

void HttpWsServer::stop(uint16_t ws_close_code) {
  if (!running_.exchange(false, std::memory_order_acq_rel)) return;
  close_all(ws_close_code);
  if (listen_fd_ >= 0) {
    ::shutdown(listen_fd_, SHUT_RDWR);
    ::close(listen_fd_);
    listen_fd_ = -1;
  }
  if (accept_thread_.joinable()) accept_thread_.join();
  if (ping_thread_.joinable()) ping_thread_.join();
  std::vector<std::thread> threads;
  {
    std::lock_guard<std::mutex> lock(client_threads_mu_);
    threads.swap(client_threads_);
  }
  for (auto& t : threads) {
    if (t.joinable()) t.join();
  }
}

void HttpWsServer::ping_loop() {
  int elapsed = 0;
  while (running_.load(std::memory_order_acquire)) {
    poll(nullptr, 0, 200);
    elapsed += 200;
    if (elapsed < cfg_.ping_interval_ms) continue;
    elapsed = 0;
    std::vector<WsConnectionPtr> list;
    {
      std::lock_guard<std::mutex> lock(conns_mu_);
      for (auto& [_, c] : conns_) list.push_back(c);
    }
    for (auto& c : list) {
      if (c->is_open()) (void)c->send_ping();
    }
  }
}

void HttpWsServer::accept_loop() {
  while (running_.load(std::memory_order_acquire)) {
    struct pollfd pfd{listen_fd_, POLLIN, 0};
    int pr = poll(&pfd, 1, 200);
    if (pr <= 0) continue;
    struct sockaddr_storage remote_ss{};
    socklen_t rlen = sizeof(remote_ss);
    int cfd = accept(listen_fd_, reinterpret_cast<struct sockaddr*>(&remote_ss), &rlen);
    if (cfd < 0) continue;

    int yes = 1;
    setsockopt(cfd, IPPROTO_TCP, TCP_NODELAY, &yes, sizeof(yes));

    uint16_t remote_port = 0, local_port = 0;
    std::string remote_ip = ip_to_str(remote_ss, &remote_port);
    struct sockaddr_storage local_ss{};
    socklen_t llen = sizeof(local_ss);
    std::string local_ip;
    if (getsockname(cfd, reinterpret_cast<struct sockaddr*>(&local_ss), &llen) == 0) {
      local_ip = ip_to_str(local_ss, &local_port);
    }

    if (cfg_.accept_private_peers_only && !is_non_public_ipv4(remote_ip)) {
      ::close(cfd);
      continue;
    }
    if (cfg_.tcp_accept_filter && !cfg_.tcp_accept_filter(remote_ip)) {
      ::close(cfd);
      continue;
    }

    std::lock_guard<std::mutex> lock(client_threads_mu_);
    // Avoid unbounded thread vector growth by joining detached/finished threads lazily.
    if (client_threads_.size() > 256) {
      ::close(cfd);
      continue;
    }
    client_threads_.emplace_back([this, cfd, remote_ip = std::move(remote_ip), remote_port,
                                  local_ip = std::move(local_ip), local_port] {
      handle_client(cfd, std::move(remote_ip), remote_port, std::move(local_ip), local_port);
    });
  }
}

void HttpWsServer::handle_client(int fd, std::string remote_ip, uint16_t remote_port,
                                 std::string local_ip, uint16_t local_port) {
  HttpRequest req;
  req.remote_ip = remote_ip;
  req.local_ip = local_ip;
  req.remote_port = remote_port;
  req.local_port = local_port;
  std::string leftover;
  if (!read_http_request(fd, req, leftover, cfg_.max_http_body_bytes)) {
    ::close(fd);
    return;
  }

  std::string upgrade = to_lower(req.header("upgrade"));
  if (req.method == "GET" && upgrade == "websocket" && req.has_header("sec-websocket-key")) {
    int status = cfg_.ws_verify ? cfg_.ws_verify(req) : 404;
    if (status != 200) {
      HttpResponse denied;
      denied.status = status;
      denied.body.clear();
      send_http_response(fd, denied);
      ::close(fd);
      return;
    }
    size_t count = 0;
    {
      std::lock_guard<std::mutex> lock(conns_mu_);
      count = conns_.size();
    }
    std::string accept_val = ws_accept_key(req.header("sec-websocket-key"));
    std::string resp = "HTTP/1.1 101 Switching Protocols\r\n"
                       "Upgrade: websocket\r\n"
                       "Connection: Upgrade\r\n"
                       "Sec-WebSocket-Accept: " + accept_val + "\r\n\r\n";
    if (!write_all(fd, reinterpret_cast<const uint8_t*>(resp.data()), resp.size())) {
      ::close(fd);
      return;
    }
    auto conn = std::make_shared<WsConnection>(next_conn_id_++, fd, req.path, remote_ip, local_ip);
    if (count >= cfg_.max_ws_connections) {
      conn->close(1013, "Maximum connections reached");
      return;
    }
    {
      std::lock_guard<std::mutex> lock(conns_mu_);
      conns_[conn->id()] = conn;
    }
    serve_ws(conn, std::move(leftover));
    return;
  }

  if (cfg_.http_handler) {
    if (auto resp = cfg_.http_handler(req)) {
      send_http_response(fd, *resp);
      ::close(fd);
      return;
    }
  }
  HttpResponse not_found;
  not_found.status = 404;
  send_http_response(fd, not_found);
  ::close(fd);
}

void HttpWsServer::serve_ws(WsConnectionPtr conn, std::string buf) {
  if (cfg_.on_ws_open) cfg_.on_ws_open(conn);
  uint16_t close_code = 1006;
  bool frag_active = false;
  uint8_t frag_opcode = 0;
  std::string frag_buf;

  while (conn->is_open() && running_.load(std::memory_order_acquire)) {
    std::string h2;
    if (!read_bytes_from_stream(conn->fd_, buf, 2, conn->open_, h2)) break;
    uint8_t b0 = static_cast<uint8_t>(h2[0]);
    uint8_t b1 = static_cast<uint8_t>(h2[1]);
    bool fin = (b0 & 0x80) != 0;
    uint8_t opcode = b0 & 0x0f;
    bool masked = (b1 & 0x80) != 0;
    uint64_t plen = b1 & 0x7f;

    if (plen == 126) {
      std::string ext;
      if (!read_bytes_from_stream(conn->fd_, buf, 2, conn->open_, ext)) break;
      plen = (uint64_t(uint8_t(ext[0])) << 8) | uint64_t(uint8_t(ext[1]));
    } else if (plen == 127) {
      std::string ext;
      if (!read_bytes_from_stream(conn->fd_, buf, 8, conn->open_, ext)) break;
      plen = 0;
      for (int i = 0; i < 8; ++i) plen = (plen << 8) | uint64_t(uint8_t(ext[i]));
    }
    if (plen > cfg_.max_ws_frame_bytes) {
      close_code = 1009;
      conn->close(1009, "Frame too large");
      break;
    }
    uint8_t mask[4]{};
    if (masked) {
      std::string mstr;
      if (!read_bytes_from_stream(conn->fd_, buf, 4, conn->open_, mstr)) break;
      std::memcpy(mask, mstr.data(), 4);
    }
    std::string payload;
    if (plen > 0) {
      if (!read_bytes_from_stream(conn->fd_, buf, static_cast<size_t>(plen), conn->open_, payload)) break;
      if (masked) {
        for (size_t i = 0; i < payload.size(); ++i) payload[i] ^= static_cast<char>(mask[i & 3]);
      }
    }

    if (opcode == 0x8) {
      close_code = (payload.size() >= 2)
                       ? static_cast<uint16_t>((uint8_t(payload[0]) << 8) | uint8_t(payload[1]))
                       : 1000;
      conn->close(close_code, "");
      break;
    }
    if (opcode == 0x9) {
      (void)conn->send_frame(0xA, reinterpret_cast<const uint8_t*>(payload.data()), payload.size());
      continue;
    }
    if (opcode == 0xA) {
      conn->awaiting_pong_.store(false, std::memory_order_release);
      continue;
    }
    if (opcode == 0x1 || opcode == 0x2) {
      if (fin) {
        if (cfg_.on_ws_message) cfg_.on_ws_message(conn, opcode == 0x2, std::move(payload));
      } else {
        frag_active = true;
        frag_opcode = opcode;
        frag_buf = std::move(payload);
      }
    } else if (opcode == 0x0 && frag_active) {
      if (frag_buf.size() + payload.size() > cfg_.max_ws_frame_bytes) {
        close_code = 1009;
        conn->close(1009, "Message too large");
        break;
      }
      frag_buf.append(payload);
      if (fin) {
        frag_active = false;
        std::string full = std::move(frag_buf);
        frag_buf.clear();
        if (cfg_.on_ws_message) cfg_.on_ws_message(conn, frag_opcode == 0x2, std::move(full));
      }
    }
  }

  conn->shutdown_fd();
  {
    std::lock_guard<std::mutex> lock(conns_mu_);
    conns_.erase(conn->id());
  }
  if (cfg_.on_ws_close) cfg_.on_ws_close(conn, close_code);
}

int verify_local_desktop_request(const HttpRequest& req, const std::string& expected_bearer_token) {
  if (expected_bearer_token.empty()) return 404;
  if (req.remote_ip != "127.0.0.1" || req.local_ip != "127.0.0.1" || req.has_header("origin")) {
    return 403;
  }
  std::string auth = req.header("authorization");
  std::string expected = "Bearer " + expected_bearer_token;
  if (!crypto::constant_time_equal(auth, expected)) {
    return 401;
  }
  return 200;
}

bool is_non_public_ipv4(const std::string& ip) {
  struct in_addr a{};
  if (inet_pton(AF_INET, ip.c_str(), &a) != 1) return false;
  uint32_t h = ntohl(a.s_addr);
  uint8_t o1 = uint8_t((h >> 24) & 0xff);
  uint8_t o2 = uint8_t((h >> 16) & 0xff);
  if (o1 == 127) return true;                          // 127.0.0.0/8 loopback
  if (o1 == 10) return true;                           // 10.0.0.0/8 RFC1918
  if (o1 == 172 && o2 >= 16 && o2 <= 31) return true;  // 172.16.0.0/12 RFC1918
  if (o1 == 192 && o2 == 168) return true;             // 192.168.0.0/16 RFC1918
  if (o1 == 100 && o2 >= 64 && o2 <= 127) return true; // 100.64.0.0/10 CGNAT / Tailscale
  if (o1 == 169 && o2 == 254) return true;             // 169.254.0.0/16 link-local
  return false;
}

}  // namespace sunshine::net
