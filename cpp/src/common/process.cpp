#include "common/process.hpp"

#include "common/fs_atomic.hpp"

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <sys/wait.h>
#include <unistd.h>
#if defined(__APPLE__)
#include <mach-o/dyld.h>
#endif

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <set>

extern char** environ;

namespace sunshine::proc {

namespace {

void set_nonblock(int fd) {
  int flags = fcntl(fd, F_GETFL, 0);
  if (flags >= 0) fcntl(fd, F_SETFL, flags | O_NONBLOCK);
}

bool pipe_cloexec(int (&ends)[2]) {
#if defined(__linux__)
  return pipe2(ends, O_CLOEXEC) == 0;
#else
  if (pipe(ends) != 0) return false;
  for (auto fd : ends) {
    auto flags = fcntl(fd, F_GETFD, 0);
    if (flags < 0 || fcntl(fd, F_SETFD, flags | FD_CLOEXEC) < 0) return false;
  }
  return true;
#endif
}

std::vector<char*> to_cargv(const std::string& exe, const std::vector<std::string>& args,
                            std::vector<std::string>& storage) {
  storage.clear();
  storage.reserve(args.size() + 1);
  storage.push_back(exe);
  for (const auto& a : args) storage.push_back(a);
  std::vector<char*> out;
  out.reserve(storage.size() + 1);
  for (auto& s : storage) out.push_back(s.data());
  out.push_back(nullptr);
  return out;
}

}  // namespace

std::string find_executable_in_path(const std::string& name,
                                    const std::vector<std::string>& extra_dirs) {
  if (name.empty()) return "";
  if (name.find('/') != std::string::npos) {
    return fs::is_executable(name) ? name : "";
  }
  std::vector<std::string> dirs;
  if (const char* path = std::getenv("PATH"); path && *path) {
    std::string_view sv(path);
    size_t start = 0;
    while (true) {
      size_t col = sv.find(':', start);
      std::string_view d = (col == std::string_view::npos) ? sv.substr(start) : sv.substr(start, col - start);
      if (!d.empty()) dirs.emplace_back(d);
      if (col == std::string_view::npos) break;
      start = col + 1;
    }
  }
  for (const auto& d : extra_dirs) {
    if (!d.empty()) dirs.push_back(d);
  }
  for (const auto& d : dirs) {
    std::string cand = fs::join_path(d, name);
    if (fs::is_executable(cand)) return cand;
  }
  return "";
}

std::string self_executable_path() {
#if defined(__APPLE__)
  char buf[PATH_MAX];
  uint32_t size = sizeof(buf);
  if (_NSGetExecutablePath(buf, &size) == 0) {
    return fs::realpath_safe(buf);
  }
  std::string big(size, '\0');
  if (_NSGetExecutablePath(big.data(), &size) == 0) {
    return fs::realpath_safe(big.c_str());
  }
  return "";
#else
  char buf[PATH_MAX];
  ssize_t n = readlink("/proc/self/exe", buf, sizeof(buf) - 1);
  if (n > 0) {
    buf[n] = '\0';
    return std::string(buf, static_cast<size_t>(n));
  }
  return "";
#endif
}

std::string self_executable_dir() {
  std::string exe = self_executable_path();
  return exe.empty() ? "." : fs::parent_dir(exe);
}

std::vector<std::string> build_env_vec(const ExecOptions& opts) {
  std::map<std::string, std::string> env;
  if (opts.inherit_env && environ) {
    for (char** p = environ; *p; ++p) {
      std::string_view kv(*p);
      size_t eq = kv.find('=');
      if (eq != std::string_view::npos) {
        env[std::string(kv.substr(0, eq))] = std::string(kv.substr(eq + 1));
      }
    }
  }
  for (const auto& k : opts.env_unset) env.erase(k);
  for (const auto& [k, v] : opts.env_override) env[k] = v;
  std::vector<std::string> out;
  out.reserve(env.size());
  for (const auto& [k, v] : env) {
    out.push_back(k + "=" + v);
  }
  return out;
}

PipedChild spawn_piped(const std::string& executable,
                       const std::vector<std::string>& args,
                       const ExecOptions& opts) {
  PipedChild child;
  int in_p[2]{-1, -1}, out_p[2]{-1, -1}, err_p[2]{-1, -1}, exec_p[2]{-1, -1};
  if (!pipe_cloexec(in_p) || !pipe_cloexec(out_p) || !pipe_cloexec(err_p) || !pipe_cloexec(exec_p)) {
    for (int fd : {in_p[0], in_p[1], out_p[0], out_p[1], err_p[0], err_p[1], exec_p[0], exec_p[1]}) {
      if (fd >= 0) close(fd);
    }
    return child;
  }

  auto env_storage = build_env_vec(opts);
  std::vector<char*> envp;
  envp.reserve(env_storage.size() + 1);
  for (auto& s : env_storage) envp.push_back(s.data());
  envp.push_back(nullptr);

  std::vector<std::string> arg_storage;
  auto argv = to_cargv(executable, args, arg_storage);

  pid_t pid = fork();
  if (pid < 0) {
    for (int fd : {in_p[0], in_p[1], out_p[0], out_p[1], err_p[0], err_p[1], exec_p[0], exec_p[1]}) {
      close(fd);
    }
    return child;
  }
  if (pid == 0) {
    setpgid(0, 0);
    dup2(in_p[0], STDIN_FILENO);
    dup2(out_p[1], STDOUT_FILENO);
    dup2(err_p[1], STDERR_FILENO);
    for (int fd : {in_p[0], in_p[1], out_p[0], out_p[1], err_p[0], err_p[1], exec_p[0]}) {
      close(fd);
    }
    if (!opts.cwd.empty()) {
      if (chdir(opts.cwd.c_str()) != 0) {
        int e = errno;
        (void)write(exec_p[1], &e, sizeof(e));
        _exit(127);
      }
    }
    // Use execvp with modified environ so bare executable names resolve on PATH.
    environ = envp.data();
    execvp(executable.c_str(), argv.data());
    int e = errno;
    (void)write(exec_p[1], &e, sizeof(e));
    _exit(127);
  }

  close(in_p[0]);
  close(out_p[1]);
  close(err_p[1]);
  close(exec_p[1]);
  int exec_err = 0;
  ssize_t er;
  do {
    er = read(exec_p[0], &exec_err, sizeof(exec_err));
  } while (er < 0 && errno == EINTR);
  close(exec_p[0]);
  if (er != 0) {
    if (er < 0) kill(pid, SIGKILL);
    int st = 0;
    while (waitpid(pid, &st, 0) < 0 && errno == EINTR) {}
    close(in_p[1]);
    close(out_p[0]);
    close(err_p[0]);
    return child;
  }
  child.pid = pid;
  child.stdin_fd = in_p[1];
  child.stdout_fd = out_p[0];
  child.stderr_fd = err_p[0];
  return child;
}

ExecResult run_sync(const std::string& executable,
                    const std::vector<std::string>& args,
                    const ExecOptions& opts) {
  ExecResult res;
  auto child = spawn_piped(executable, args, opts);
  if (!child.valid()) {
    res.spawn_failed = true;
    res.spawn_error = "Failed to spawn " + executable;
    return res;
  }
  set_nonblock(child.stdin_fd);
  set_nonblock(child.stdout_fd);
  set_nonblock(child.stderr_fd);

  size_t in_off = 0;
  if (opts.stdin_data.empty()) {
    close(child.stdin_fd);
    child.stdin_fd = -1;
  }

  auto deadline = std::chrono::steady_clock::now() +
                  std::chrono::milliseconds(opts.timeout_ms > 0 ? opts.timeout_ms : 3600000);
  char buf[16384];
  while (child.stdin_fd >= 0 || child.stdout_fd >= 0 || child.stderr_fd >= 0) {
    if (opts.cancel && opts.cancel->load(std::memory_order_relaxed)) {
      res.cancelled = true;
      kill_process_group(child.pid, SIGTERM);
      break;
    }
    auto now = std::chrono::steady_clock::now();
    if (now >= deadline) {
      res.timed_out = true;
      kill_process_group(child.pid, SIGKILL);
      break;
    }
    int wait_ms = static_cast<int>(std::min<int64_t>(
        100, std::chrono::duration_cast<std::chrono::milliseconds>(deadline - now).count()));
    if (wait_ms < 1) wait_ms = 1;

    std::vector<struct pollfd> pfds;
    if (child.stdin_fd >= 0) pfds.push_back({child.stdin_fd, POLLOUT, 0});
    if (child.stdout_fd >= 0) pfds.push_back({child.stdout_fd, POLLIN, 0});
    if (child.stderr_fd >= 0) pfds.push_back({child.stderr_fd, POLLIN, 0});
    int pr = poll(pfds.data(), static_cast<nfds_t>(pfds.size()), wait_ms);
    if (pr < 0) {
      if (errno == EINTR) continue;
      break;
    }
    for (const auto& p : pfds) {
      if (p.fd == child.stdin_fd && (p.revents & (POLLOUT | POLLERR | POLLHUP))) {
        ssize_t n = write(child.stdin_fd, opts.stdin_data.data() + in_off,
                          opts.stdin_data.size() - in_off);
        if (n > 0) {
          in_off += static_cast<size_t>(n);
          if (in_off >= opts.stdin_data.size()) {
            close(child.stdin_fd);
            child.stdin_fd = -1;
          }
        } else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) {
          // retry
        } else {
          close(child.stdin_fd);
          child.stdin_fd = -1;
        }
      } else if ((p.fd == child.stdout_fd || p.fd == child.stderr_fd) &&
                 (p.revents & (POLLIN | POLLHUP | POLLERR))) {
        std::string& dst = (p.fd == child.stdout_fd) ? res.stdout_data : res.stderr_data;
        while (std::chrono::steady_clock::now() < deadline &&
               !(opts.cancel && opts.cancel->load(std::memory_order_relaxed))) {
          ssize_t n = read(p.fd, buf, sizeof(buf));
          if (n > 0) {
            if (dst.size() < opts.max_output_bytes) {
              size_t take = std::min(static_cast<size_t>(n), opts.max_output_bytes - dst.size());
              dst.append(buf, take);
            }
          } else if (n == 0) {
            close(p.fd);
            if (p.fd == child.stdout_fd) child.stdout_fd = -1;
            else child.stderr_fd = -1;
            break;
          } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
            break;
          } else if (errno == EINTR) {
            continue;
          } else {
            close(p.fd);
            if (p.fd == child.stdout_fd) child.stdout_fd = -1;
            else child.stderr_fd = -1;
            break;
          }
        }
      }
    }
  }

  if (child.stdin_fd >= 0) close(child.stdin_fd);
  if (child.stdout_fd >= 0) close(child.stdout_fd);
  if (child.stderr_fd >= 0) close(child.stderr_fd);

  int status = 0;
  auto grace = std::chrono::steady_clock::now() + std::chrono::seconds(2);
  while (true) {
    pid_t w = waitpid(child.pid, &status, WNOHANG);
    if (w == child.pid) break;
    if (w < 0) {
      if (errno == EINTR) continue;
      return res;
    }
    auto now = std::chrono::steady_clock::now();
    if (!res.cancelled && opts.cancel && opts.cancel->load(std::memory_order_relaxed)) {
      res.cancelled = true;
      grace = now + std::chrono::seconds(2);
      kill_process_group(child.pid, SIGTERM);
    }
    if (res.timed_out || now >= deadline || (res.cancelled && now >= grace)) {
      if (!res.cancelled) res.timed_out = true;
      kill_process_group(child.pid, SIGKILL);
      while (waitpid(child.pid, &status, 0) < 0 && errno == EINTR) {}
      break;
    }
    poll(nullptr, 0, 2);
  }
  if (WIFEXITED(status)) {
    res.exit_code = WEXITSTATUS(status);
  } else if (WIFSIGNALED(status)) {
    res.term_signal = WTERMSIG(status);
    res.exit_code = 128 + res.term_signal;
  }
  return res;
}

void close_piped_child(PipedChild& child, int grace_ms) {
  if (child.stdin_fd >= 0) {
    close(child.stdin_fd);
    child.stdin_fd = -1;
  }
  if (child.stdout_fd >= 0) {
    close(child.stdout_fd);
    child.stdout_fd = -1;
  }
  if (child.stderr_fd >= 0) {
    close(child.stderr_fd);
    child.stderr_fd = -1;
  }
  if (child.pid <= 0) return;
  kill_process_group(child.pid, SIGTERM);
  auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(grace_ms);
  int st = 0;
  while (std::chrono::steady_clock::now() < deadline) {
    pid_t w = waitpid(child.pid, &st, WNOHANG);
    if (w == child.pid || (w < 0 && errno != EINTR)) {
      child.pid = -1;
      return;
    }
    poll(nullptr, 0, 20);
  }
  kill_process_group(child.pid, SIGKILL);
  while (waitpid(child.pid, &st, 0) < 0 && errno == EINTR) {}
  child.pid = -1;
}

void kill_process_group(pid_t pgid, int sig) {
  if (pgid <= 0) return;
  if (kill(-pgid, sig) != 0 && errno == ESRCH) {
    kill(pgid, sig);
  }
}

bool is_pid_alive(pid_t pid) {
  if (pid <= 0) return false;
  return kill(pid, 0) == 0 || errno == EPERM;
}

}  // namespace sunshine::proc
