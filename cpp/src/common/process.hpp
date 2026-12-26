#pragma once

#include <sys/types.h>

#include <atomic>
#include <map>
#include <string>
#include <vector>

namespace sunshine::proc {

struct ExecOptions {
  std::string cwd;
  std::map<std::string, std::string> env_override;
  std::vector<std::string> env_unset;
  std::string stdin_data;
  int timeout_ms = 30000;
  size_t max_output_bytes = 8 * 1024 * 1024;
  std::atomic<bool>* cancel = nullptr;
  bool inherit_env = true;
};

struct ExecResult {
  int exit_code = -1;
  int term_signal = 0;
  bool timed_out = false;
  bool cancelled = false;
  bool spawn_failed = false;
  std::string spawn_error;
  std::string stdout_data;
  std::string stderr_data;
};

std::string find_executable_in_path(const std::string& name,
                                    const std::vector<std::string>& extra_dirs = {});
std::string self_executable_path();
std::string self_executable_dir();
std::vector<std::string> build_env_vec(const ExecOptions& opts);

ExecResult run_sync(const std::string& executable,
                    const std::vector<std::string>& args,
                    const ExecOptions& opts = {});

struct PipedChild {
  pid_t pid = -1;
  int stdin_fd = -1;
  int stdout_fd = -1;
  int stderr_fd = -1;
  bool valid() const { return pid > 0; }
};

PipedChild spawn_piped(const std::string& executable,
                       const std::vector<std::string>& args,
                       const ExecOptions& opts = {});
void close_piped_child(PipedChild& child, int grace_ms = 1500);
void kill_process_group(pid_t pgid, int sig);
bool is_pid_alive(pid_t pid);

}  // namespace sunshine::proc
