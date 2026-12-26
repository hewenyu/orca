#include "agents/harness_process.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/log.hpp"
#include "common/utf_hash.hpp"

#include <fcntl.h>
#include <poll.h>
#include <unistd.h>

#include <algorithm>
#include <cerrno>
#include <chrono>

namespace sunshine::agents {
using namespace std::chrono_literals;

std::string string_field(const json& object, const std::string& name, const std::string& fallback) {
  auto it = object.find(name);
  return it != object.end() && it->is_string() ? it->get<std::string>() : fallback;
}

std::string agent_executable(const std::string& name) {
  return proc::find_executable_in_path(name, {
      fs::join_path(fs::home_dir(), ".local/bin"), fs::join_path(fs::home_dir(), ".gemini/bin"),
      "/opt/homebrew/bin", "/usr/local/bin"});
}

void set_session_environment(proc::ExecOptions& options, const std::string& profile,
                             const std::string& session_id, const std::string& workspace_id) {
  auto& env = options.env_override;
  env["SUNSHINE_USER_DATA"] = env["ORCA_USER_DATA"] = env["ORCA_USER_DATA_PATH"] = profile;
  env["SUNSHINE_SESSION_ID"] = env["ORCA_SESSION_ID"] = env["ORCA_AGENT_SESSION_ID"] = session_id;
  env["SUNSHINE_WORKTREE_ID"] = env["ORCA_WORKTREE_ID"] = workspace_id;
  auto cli = fs::join_path(proc::self_executable_dir(), std::string(brand::kCliCommand));
  if (fs::is_executable(cli)) env[std::string(brand::kCliCommandEnvVar)] = cli;
}

json rpc_message(int id, const std::string& method, const json& params) {
  return {{"jsonrpc", "2.0"}, {"id", id}, {"method", method}, {"params", params}};
}

std::string provider_error(const json& error) {
  if (error.is_string()) return error.get<std::string>();
  return string_field(error, "message", "Provider rejected the request");
}

HarnessProcess::~HarnessProcess() { stop(); }

bool HarnessProcess::start(const std::string& bin, const std::vector<std::string>& args,
                           const proc::ExecOptions& opts, Handler handler, OnExit on_exit,
                           std::string& err) {
  child_ = proc::spawn_piped(bin, args, opts);
  if (!child_.valid()) {
    err = "Could not launch " + bin + " in " + opts.cwd;
    return false;
  }
  int flags = fcntl(child_.stdin_fd, F_GETFL, 0);
  if (flags < 0 || fcntl(child_.stdin_fd, F_SETFL, flags | O_NONBLOCK) != 0) {
    err = "Could not configure agent stdin";
    proc::close_piped_child(child_);
    return false;
  }
  running_ = true;
  try {
    reader_ = std::thread(&HarnessProcess::read_loop, this, std::move(handler), std::move(on_exit));
  } catch (const std::system_error&) {
    running_ = false;
    proc::close_piped_child(child_);
    err = "Could not start agent reader";
    return false;
  }
  return true;
}

bool HarnessProcess::send(const json& frame) {
  const std::string line = frame.dump() + "\n";
  std::lock_guard lock(write_mu_);
  auto deadline = std::chrono::steady_clock::now() + 10s;
  size_t off = 0;
  while (alive() && off < line.size()) {
    ssize_t n = ::write(child_.stdin_fd, line.data() + off, line.size() - off);
    if (n > 0) {
      off += static_cast<size_t>(n);
    } else if (n < 0 && errno == EINTR) {
      continue;
    } else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK) &&
               std::chrono::steady_clock::now() < deadline) {
      pollfd fd{child_.stdin_fd, POLLOUT, 0};
      ::poll(&fd, 1, 100);
    } else {
      running_ = false;
      break;
    }
  }
  return off == line.size();
}

bool HarnessProcess::call(const json& request, json& result, std::string& err, int timeout_ms,
                          const std::atomic<bool>* cancel) {
  const auto id = request.at(request.contains("request_id") ? "request_id" : "id").dump();
  {
    std::lock_guard lock(pending_mu_);
    pending_.emplace(id, nullptr);
  }
  if (!send(request)) {
    std::lock_guard lock(pending_mu_);
    pending_.erase(id);
    err = exit_error_.empty() ? "Agent input stream closed" : exit_error_;
    return false;
  }
  std::unique_lock lock(pending_mu_);
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout_ms);
  auto ready = [&] { return !pending_.at(id).is_null() || !alive(); };
  while (!ready() && !(cancel && cancel->load())) {
    auto now = std::chrono::steady_clock::now();
    if (now >= deadline) break;
    changed_.wait_until(lock, cancel ? std::min(deadline, now + 100ms) : deadline);
  }
  auto frame = std::move(pending_.at(id));
  pending_.erase(id);
  if (frame.is_null()) {
    if (cancel && cancel->load()) err = "Agent request cancelled";
    else if (alive()) err = "Timed out waiting for " + string_field(request, "method", "agent initialization");
    else err = exit_error_.empty() ? "Agent exited before replying" : exit_error_;
    return false;
  }
  if (frame.contains("error") && !frame["error"].is_null()) {
    err = provider_error(frame["error"]);
    return false;
  }
  result = frame.value("result", json::object());
  return true;
}

bool HarnessProcess::dispatch_response(const json& frame) {
  std::string key;
  json response;
  if (frame.contains("id") && !frame.contains("method") &&
      (frame.contains("result") || frame.contains("error"))) {
    key = frame.at("id").dump();
    response = frame;
  } else if (string_field(frame, "type") == "control_response") {
    const auto& reply = frame.at("response");
    key = reply.at("request_id").dump();
    if (string_field(reply, "subtype") == "success") {
      response["result"] = reply.value("response", json::object());
    } else {
      response["error"] = reply.value("error", json("Agent control request failed"));
    }
  } else {
    return false;
  }
  std::lock_guard lock(pending_mu_);
  const auto it = pending_.find(key);
  if (it == pending_.end()) return false;
  it->second = std::move(response);
  changed_.notify_all();
  return true;
}

void HarnessProcess::read_loop(Handler handler, OnExit on_exit) {
  RawLineSplitter lines;
  pollfd fds[] = {{child_.stdout_fd, POLLIN, 0}, {child_.stderr_fd, POLLIN, 0}};
  char bytes[16384];
  std::string error = "Agent process closed its output stream";
  auto accept = [&](const std::string& line) {
    if (line.empty()) return;
    auto frame = json::parse(line, nullptr, false);
    if (!frame.is_object()) return;
    if (!dispatch_response(frame)) handler(frame);
  };
  try {
    while (alive()) {
      int events = ::poll(fds, 2, 100);
      if (events < 0 && errno == EINTR) continue;
      if (events < 0) break;
      if (fds[1].revents) {
        // Vendor diagnostics may contain credentials. Drain them without forwarding to clients.
        if (::read(fds[1].fd, bytes, sizeof(bytes)) <= 0 && errno != EINTR) fds[1].fd = -1;
      }
      if (!fds[0].revents) continue;
      auto n = ::read(fds[0].fd, bytes, sizeof(bytes));
      if (n < 0 && errno == EINTR) continue;
      if (n <= 0) {
        accept(lines.flush());
        break;
      }
      for (const auto& line : lines.push(std::string_view(bytes, static_cast<size_t>(n)))) {
        if (!alive()) break;
        accept(line);
      }
    }
  } catch (const std::exception&) {
    error = "Malformed agent protocol response";
  }
  {
    std::lock_guard lock(pending_mu_);
    running_ = false;
    exit_error_ = error;
    changed_.notify_all();
  }
  if (!stopping_) {
    try {
      on_exit(error);
    } catch (const std::exception&) {
      log::error("Could not record agent disconnection");
    }
  }
  std::lock_guard lock(write_mu_);
  proc::close_piped_child(child_);
}

void HarnessProcess::stop() {
  std::lock_guard lock(join_mu_);
  stopping_ = true;
  changed_.notify_all();
  if (reader_.joinable()) reader_.join();
}

}  // namespace sunshine::agents
