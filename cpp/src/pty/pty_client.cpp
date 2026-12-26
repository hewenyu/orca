#include "pty/pty_client.hpp"

#include "common/fs_atomic.hpp"
#include "common/json_canon.hpp"
#include "common/process.hpp"
#include "pty/pty_host.hpp"

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

#include <chrono>
#include <cstring>

namespace sunshine::pty {

PtyClient::PtyClient(std::string profile_dir) : profile_dir_(std::move(profile_dir)) {}

PtyClient::~PtyClient() { disconnect(); }

void PtyClient::set_event_callback(EventCallback cb) {
  std::lock_guard<std::mutex> lock(cb_mu_);
  event_cb_ = std::move(cb);
}

bool PtyClient::spawn_detached_host() {
#ifdef __linux__
  // readlink appends " (deleted)" when a running daemon has been replaced by a rebuild.
  const std::string self = "/proc/self/exe";
#else
  std::string self = proc::self_executable_path();
  if (self.empty()) return false;
#endif
  pid_t pid = fork();
  if (pid < 0) return false;
  if (pid == 0) {
    setsid();
    pid_t grand = fork();
    if (grand < 0) _exit(127);
    if (grand > 0) _exit(0);
    int devnull = open("/dev/null", O_RDWR);
    if (devnull >= 0) {
      dup2(devnull, STDIN_FILENO);
      dup2(devnull, STDOUT_FILENO);
      dup2(devnull, STDERR_FILENO);
      if (devnull > 2) close(devnull);
    }
    long max_fd = sysconf(_SC_OPEN_MAX);
    if (max_fd < 0 || max_fd > 4096) max_fd = 1024;
    for (int fd = 3; fd < max_fd; ++fd) close(fd);
    execl(self.c_str(), self.c_str(), "--pty-host", "--profile", profile_dir_.c_str(), nullptr);
    _exit(127);
  }
  int st = 0;
  (void)waitpid(pid, &st, 0);
  return true;
}

bool PtyClient::ensure_connected(int timeout_ms) {
  std::lock_guard lock(connection_mu_);
  return connect_locked(timeout_ms);
}

bool PtyClient::connect_locked(int timeout_ms) {
  if (connected_.load(std::memory_order_acquire)) return true;
  disconnect_locked();
  auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout_ms);
  bool spawned = false;
  std::string sock_path = pty_socket_path(profile_dir_);
  while (std::chrono::steady_clock::now() < deadline) {
    auto tok = fs::read_file(pty_token_path(profile_dir_));
    if (tok && fs::path_exists(sock_path) && fs::is_trusted_private_dir(fs::parent_dir(sock_path))) {
      int fd = socket(AF_UNIX, SOCK_STREAM, 0);
      if (fd >= 0 && sock_path.size() < sizeof(sockaddr_un::sun_path)) {
        struct sockaddr_un addr{};
        addr.sun_family = AF_UNIX;
        std::memcpy(addr.sun_path, sock_path.c_str(), sock_path.size() + 1);
        if (::connect(fd, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) == 0) {
          timeval limit{5, 0};
          setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof(limit));
          fd_ = fd;
          token_ = trim(*tok);
          stopping_.store(false, std::memory_order_release);
          connected_.store(true, std::memory_order_release);
          reader_ = std::thread([this, fd] { reader_loop(fd); });
          return true;
        }
        ::close(fd);
      }
    }
    if (!spawned) {
      spawned = spawn_detached_host();
    }
    poll(nullptr, 0, 50);
  }
  return false;
}

void PtyClient::disconnect() {
  std::lock_guard lock(connection_mu_);
  disconnect_locked();
}

void PtyClient::disconnect_locked() {
  stopping_.store(true, std::memory_order_release);
  connected_.store(false, std::memory_order_release);
  if (fd_ >= 0) ::shutdown(fd_, SHUT_RDWR);
  if (reader_.joinable()) reader_.join();
  if (fd_ >= 0) ::close(fd_);
  fd_ = -1;
  cancel_pending();
}

void PtyClient::cancel_pending() {
  {
    std::lock_guard lock(wait_mu_);
    std::erase_if(replies_, [](const auto& entry) { return !entry.second; });
  }
  wait_cv_.notify_all();
}

void PtyClient::reader_loop(int fd) {
  std::string buf;
  char tmp[16384];
  while (!stopping_.load(std::memory_order_acquire) && fd >= 0) {
    struct pollfd pfd{fd, POLLIN, 0};
    int pr = poll(&pfd, 1, 200);
    if (pr == 0) continue;
    if (pr < 0) {
      if (errno == EINTR) continue;
      break;
    }
    ssize_t n = recv(fd, tmp, sizeof(tmp), 0);
    if (n <= 0) break;
    buf.append(tmp, static_cast<size_t>(n));
    while (true) {
      size_t nl = buf.find('\n');
      if (nl == std::string::npos) break;
      std::string line = buf.substr(0, nl);
      buf.erase(0, nl + 1);
      if (line.empty()) continue;
      try {
        json msg = json::parse(line);
        if (msg.contains("event")) {
          EventCallback cb;
          {
            std::lock_guard<std::mutex> lock(cb_mu_);
            cb = event_cb_;
          }
          if (cb) cb(msg);
        } else if (msg.contains("id") && msg["id"].is_string()) {
          std::string reply_id = msg["id"].get<std::string>();
          std::lock_guard<std::mutex> lock(wait_mu_);
          auto it = replies_.find(reply_id);
          if (it == replies_.end()) continue;
          it->second = std::move(msg);
          wait_cv_.notify_all();
        }
      } catch (...) {
      }
    }
  }
  connected_.store(false, std::memory_order_release);
  cancel_pending();
}

std::optional<json> PtyClient::request(const std::string& cmd, const json& params, int timeout_ms) {
  std::string id = std::to_string(next_id_++);
  {
    std::lock_guard lock(connection_mu_);
    if (!connect_locked(3000)) return std::nullopt;
    json req = {{"id", id}, {"token", token_}, {"cmd", cmd}, {"params", params}, {"observeProgramStatus", true}};
    std::string line = req.dump() + "\n";
    {
      std::lock_guard wait_lock(wait_mu_);
      if (!connected_.load(std::memory_order_acquire)) return std::nullopt;
      replies_.try_emplace(id, std::nullopt);
    }
    size_t off = 0;
    while (off < line.size()) {
      ssize_t n = send(fd_, line.data() + off, line.size() - off,
#ifdef MSG_NOSIGNAL
                       MSG_NOSIGNAL
#else
                       0
#endif
      );
      if (n > 0) off += static_cast<size_t>(n);
      else if (n < 0 && errno == EINTR) continue;
      else {
        connected_.store(false, std::memory_order_release);
        ::shutdown(fd_, SHUT_RDWR);
        cancel_pending();
        break;
      }
    }
  }
  std::unique_lock lock(wait_mu_);
  wait_cv_.wait_for(lock, std::chrono::milliseconds(timeout_ms), [&] {
    auto it = replies_.find(id);
    return it == replies_.end() || it->second.has_value();
  });
  auto entry = replies_.extract(id);
  if (entry.empty()) return std::nullopt;
  return std::move(entry.mapped());
}

}  // namespace sunshine::pty
