#pragma once

#include "common/json_canon.hpp"

#include <atomic>
#include <string>

namespace sunshine::pty {

// Runs detached persistent PTY host daemon rooted at <profile_dir>/daemon.
// Survives main sunshined restarts so live shells and scrollback remain intact.
int run_pty_host(const std::string& profile_dir, std::atomic<bool>& stop_flag);

std::string pty_daemon_dir(const std::string& profile_dir);
std::string pty_socket_path(const std::string& profile_dir);
std::string pty_pid_path(const std::string& profile_dir);
std::string pty_token_path(const std::string& profile_dir);

}  // namespace sunshine::pty
