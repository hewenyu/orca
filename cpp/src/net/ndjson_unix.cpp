#include "net/ndjson_unix.hpp"

#include "common/fs_atomic.hpp"

#include <errno.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#include <cstring>

namespace sunshine::net {

namespace {

bool write_all_unix(int fd, const char* data, size_t len) {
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

constexpr size_t kMaxNdjsonLine = 16 * 1024 * 1024;

}  // namespace

NdjsonConn::NdjsonConn(int fd) : fd_(fd) {}
NdjsonConn::~NdjsonConn() { close(); }

bool NdjsonConn::send_line(std::string_view line) {
  std::lock_guard<std::mutex> lock(write_mu_);
  if (!open_.load(std::memory_order_acquire) || fd_ < 0) return false;
  if (!write_all_unix(fd_, line.data(), line.size()) || !write_all_unix(fd_, "\n", 1)) {
    open_.store(false, std::memory_order_release);
    return false;
  }
  return true;
}

bool NdjsonConn::send_json(const json& obj) {
  return send_line(obj.dump());
}

void NdjsonConn::close() {
  std::lock_guard<std::mutex> lock(write_mu_);
  open_.store(false, std::memory_order_release);
  if (fd_ >= 0) {
    ::shutdown(fd_, SHUT_RDWR);
    ::close(fd_);
    fd_ = -1;
  }
}

NdjsonUnixServer::NdjsonUnixServer(std::string socket_path, MessageHandler on_msg, CloseHandler on_close)
    : socket_path_(std::move(socket_path)), on_msg_(std::move(on_msg)), on_close_(std::move(on_close)) {}

NdjsonUnixServer::~NdjsonUnixServer() { stop(); }

bool NdjsonUnixServer::start() {
  if (running_.load()) return true;
  std::string dir = fs::parent_dir(socket_path_);
  if (!fs::ensure_dir(dir, 0700)) return false;
  chmod(dir.c_str(), 0700);
  if (!fs::is_trusted_private_dir(dir)) return false;
  if (socket_path_.size() >= sizeof(sockaddr_un::sun_path)) return false;

  unlink(socket_path_.c_str());
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (fd < 0) return false;
  struct sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  std::memcpy(addr.sun_path, socket_path_.c_str(), socket_path_.size() + 1);
  if (bind(fd, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) != 0) {
    ::close(fd);
    return false;
  }
  chmod(socket_path_.c_str(), 0600);
  if (listen(fd, 64) != 0) {
    ::close(fd);
    unlink(socket_path_.c_str());
    return false;
  }
  listen_fd_ = fd;
  running_.store(true, std::memory_order_release);
  accept_thread_ = std::thread([this] { accept_loop(); });
  return true;
}

void NdjsonUnixServer::stop() {
  if (!running_.exchange(false, std::memory_order_acq_rel)) return;
  if (listen_fd_ >= 0) {
    ::shutdown(listen_fd_, SHUT_RDWR);
    ::close(listen_fd_);
    listen_fd_ = -1;
  }
  if (accept_thread_.joinable()) accept_thread_.join();
  std::vector<std::thread> ts;
  {
    std::lock_guard<std::mutex> lock(clients_mu_);
    ts.swap(clients_);
  }
  for (auto& t : ts) {
    if (t.joinable()) t.join();
  }
  unlink(socket_path_.c_str());
}

void NdjsonUnixServer::accept_loop() {
  while (running_.load(std::memory_order_acquire)) {
    struct pollfd pfd{listen_fd_, POLLIN, 0};
    int pr = poll(&pfd, 1, 200);
    if (pr <= 0) continue;
    int cfd = accept(listen_fd_, nullptr, nullptr);
    if (cfd < 0) continue;
    auto conn = std::make_shared<NdjsonConn>(cfd);
    std::lock_guard<std::mutex> lock(clients_mu_);
    clients_.emplace_back([this, conn] { client_loop(conn); });
  }
}

void NdjsonUnixServer::client_loop(NdjsonConnPtr conn) {
  std::string buf;
  char tmp[16384];
  while (conn->is_open() && running_.load(std::memory_order_acquire)) {
    struct pollfd pfd{conn->fd_, POLLIN, 0};
    int pr = poll(&pfd, 1, 500);
    if (pr == 0) continue;
    if (pr < 0) {
      if (errno == EINTR) continue;
      break;
    }
    ssize_t n = recv(conn->fd_, tmp, sizeof(tmp), 0);
    if (n <= 0) break;
    buf.append(tmp, static_cast<size_t>(n));
    if (buf.size() > kMaxNdjsonLine) break;
    while (true) {
      size_t nl = buf.find('\n');
      if (nl == std::string::npos) break;
      std::string line = buf.substr(0, nl);
      buf.erase(0, nl + 1);
      if (line.empty()) continue;
      if (!line.empty() && line.back() == '\r') line.pop_back();
      try {
        json msg = json::parse(line);
        if (on_msg_) on_msg_(conn, msg);
      } catch (...) {
        conn->send_json(json{{"id", "unknown"}, {"error", {{"code", "bad_request"}, {"message", "Invalid JSON"}}}});
      }
    }
  }
  conn->close();
  if (on_close_) on_close_(conn);
}

NdjsonUnixClient::NdjsonUnixClient(std::string socket_path) : socket_path_(std::move(socket_path)) {}
NdjsonUnixClient::~NdjsonUnixClient() { close(); }

bool NdjsonUnixClient::connect(int /*timeout_ms*/) {
  close();
  if (!fs::is_trusted_private_dir(fs::parent_dir(socket_path_))) return false;
  if (socket_path_.size() >= sizeof(sockaddr_un::sun_path)) return false;
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (fd < 0) return false;
  struct sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  std::memcpy(addr.sun_path, socket_path_.c_str(), socket_path_.size() + 1);
  if (::connect(fd, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) != 0) {
    ::close(fd);
    return false;
  }
  fd_ = fd;
  return true;
}

void NdjsonUnixClient::close() {
  std::lock_guard<std::mutex> lock(write_mu_);
  if (fd_ >= 0) {
    ::shutdown(fd_, SHUT_RDWR);
    ::close(fd_);
    fd_ = -1;
  }
  buf_.clear();
}

bool NdjsonUnixClient::send_json(const json& obj) {
  std::lock_guard<std::mutex> lock(write_mu_);
  if (fd_ < 0) return false;
  std::string line = obj.dump() + "\n";
  return write_all_unix(fd_, line.data(), line.size());
}

std::optional<json> NdjsonUnixClient::recv_json(int timeout_ms) {
  char tmp[16384];
  while (fd_ >= 0) {
    size_t nl = buf_.find('\n');
    if (nl != std::string::npos) {
      std::string line = buf_.substr(0, nl);
      buf_.erase(0, nl + 1);
      if (line.empty()) continue;
      if (line.back() == '\r') line.pop_back();
      try {
        json msg = json::parse(line);
        if (msg.is_object() && msg.value("_keepalive", false)) continue;
        return msg;
      } catch (...) {
        return std::nullopt;
      }
    }
    struct pollfd pfd{fd_, POLLIN, 0};
    int pr = poll(&pfd, 1, timeout_ms);
    if (pr <= 0) return std::nullopt;
    ssize_t n = recv(fd_, tmp, sizeof(tmp), 0);
    if (n <= 0) return std::nullopt;
    buf_.append(tmp, static_cast<size_t>(n));
    if (buf_.size() > kMaxNdjsonLine) return std::nullopt;
  }
  return std::nullopt;
}

}  // namespace sunshine::net
