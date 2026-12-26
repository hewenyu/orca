#include "agents/launch_environment.hpp"

#include "common/fs_atomic.hpp"

#include <pwd.h>
#include <unistd.h>

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <future>
#include <map>
#include <memory>
#include <mutex>

namespace sunshine::agents {
namespace {

using namespace std::string_view_literals;
using namespace std::chrono_literals;
using Variables = std::map<std::string, std::string>;
using Snapshot = std::shared_ptr<const Variables>;

std::string login_shell(const std::string& home) {
  if (const char* shell = std::getenv("SHELL"); shell && *shell) return shell;
  struct passwd entry{};
  struct passwd* result = nullptr;
  char buffer[16384];
  if (getpwuid_r(getuid(), &entry, buffer, sizeof(buffer), &result) || !result ||
      !entry.pw_dir || entry.pw_dir != home || !entry.pw_shell) return {};
  return entry.pw_shell;
}

bool valid_name(std::string_view name) {
  constexpr auto chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789"sv;
  return !name.empty() && !(name.front() >= '0' && name.front() <= '9') &&
         name.find_first_not_of(chars) == name.npos;
}

Snapshot capture() {
  auto home = fs::home_dir();
  auto shell = login_shell(home);
  if (!home.starts_with('/') || !shell.starts_with('/') || !fs::is_executable(shell)) return {};
  proc::ExecOptions options;
  options.cwd = home;
  options.timeout_ms = 5000;
  options.max_output_bytes = 2 * 1024 * 1024;
  options.env_override["ORCA_SHELL_PATH_PROBE"] = "1";
  strip_parent_session(options);
  auto probe = proc::run_sync(shell, {"-ilc",
      "printf '\\000SUNSHINE_ENV_BEGIN\\000'; /usr/bin/env -0; printf '\\000SUNSHINE_ENV_END\\000'"}, options);
  if (probe.exit_code != 0 || probe.timed_out) return {};
  constexpr auto begin = "\0SUNSHINE_ENV_BEGIN\0"sv;
  constexpr auto end = "\0SUNSHINE_ENV_END\0"sv;
  std::string_view body(probe.stdout_data);
  auto start = body.find(begin);
  if (start == body.npos) return {};
  body.remove_prefix(start + begin.size());
  auto stop = body.find(end);
  if (stop == body.npos) return {};
  body = body.substr(0, stop);
  auto vars = std::make_shared<Variables>();
  while (!body.empty()) {
    auto n = body.find('\0');
    if (n == body.npos) return {};
    auto pair = body.substr(0, n);
    auto eq = pair.find('=');
    if (eq != pair.npos && valid_name(pair.substr(0, eq))) {
      (*vars)[std::string(pair.substr(0, eq))] = pair.substr(eq + 1);
    }
    body.remove_prefix(n + 1);
  }
  vars->erase("ORCA_SHELL_PATH_PROBE");
  return vars->contains("PATH") ? vars : Snapshot{};
}

Snapshot login_environment() {
  using Clock = std::chrono::steady_clock;
  static std::mutex mutex;
  static Clock::time_point expires{};
  static Snapshot last;
  static std::future<Snapshot> refresh;
  std::lock_guard guard(mutex);
  if (refresh.valid()) {
    if (refresh.wait_for(0ms) != std::future_status::ready) return last;
    if (auto updated = refresh.get()) last = std::move(updated);
    expires = Clock::now() + 10s;
  } else if (Clock::now() >= expires) {
    if (expires == Clock::time_point{}) {
      last = capture();
      expires = Clock::now() + 10s;
    } else {
      refresh = std::async(std::launch::async, capture);
    }
  }
  return last;
}

std::string search_path(const Snapshot& shell) {
  std::string path;
  std::set<std::string> seen;
  auto append = [&](std::string_view dirs) {
    while (!dirs.empty()) {
      auto sep = dirs.find(':');
      auto dir = dirs.substr(0, sep);
      if (dir.starts_with('/') && dir.find_first_of("\r\n") == dir.npos && seen.emplace(dir).second) {
        if (!path.empty()) path += ':';
        path += dir;
      }
      if (sep == dirs.npos) break;
      dirs.remove_prefix(sep + 1);
    }
  };
  if (shell) append(shell->at("PATH"));
  if (const char* inherited = std::getenv("PATH")) append(inherited);
  auto home = fs::home_dir();
  if (home.starts_with('/') && home.find(':') == home.npos) {
    append(fs::join_path(home, ".local/bin"));
    append(fs::join_path(home, ".gemini/bin"));
  }
  append("/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin");
  return path;
}

}  // namespace

json normalized_shell_names(const json& value) {
  json names = json::array();
  std::set<std::string> seen;
  if (value.is_array()) {
    for (const auto& entry : value) {
      if (!entry.is_string()) continue;
      const auto& name = entry.get_ref<const std::string&>();
      if (valid_name(name) && seen.insert(name).second) names.push_back(name);
    }
  }
  return names;
}

ShellPolicy shell_policy(const json& settings) {
  ShellPolicy policy;
  policy.inherit_all = settings.at("nativeChatInheritShellEnvironment") != false;
  if (!policy.inherit_all) {
    policy.names = settings.at("nativeChatShellEnvironmentVariables").get<std::set<std::string>>();
  }
  return policy;
}

std::string agent_search_path() { return search_path(login_environment()); }

std::string agent_executable(const std::string& name, std::string_view path) {
  if (name.empty() || name.find('/') != name.npos) return {};
  while (!path.empty()) {
    auto sep = path.find(':');
    auto dir = path.substr(0, sep);
    if (dir.starts_with('/')) {
      auto candidate = fs::join_path(std::string(dir), name);
      if (fs::is_executable(candidate)) return candidate;
    }
    if (sep == path.npos) break;
    path.remove_prefix(sep + 1);
  }
  return {};
}

void strip_parent_session(proc::ExecOptions& options) {
  for (auto key : {"CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_SESSION_ID",
                   "CLAUDE_CODE_BRIDGE_SESSION_ID", "CLAUDE_CODE_HOST_SESSION_ID", "CLAUDE_CODE_SESSION_ATTENDED",
                   "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_EXECPATH",
                   "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_DESKTOP_APP_VERSION", "CLAUDE_EFFORT", "CLAUDE_PID",
                   "CLAUDE_AGENT_SDK_VERSION", "CODEX_THREAD_ID", "CODEX_SESSION_ID", "CODEX_TOOL_CALL_ID",
                   "CODEX_VERSION", "CODEX_CI", "CODEX_PERMISSION_PROFILE", "CODEX_APPLY_PATCH_PRESERVE_LINE_ENDINGS",
                   "CODEX_PLUGIN_METRICS_OUTPUT", "CODEX_WINDOWS_REGISTERED_CORE", "ORCA_AZURE_DEVOPS_TOKEN",
                   "ORCA_AZURE_DEVOPS_PAT", "ORCA_AZURE_DEVOPS_ACCESS_TOKEN", "ORCA_GITEA_TOKEN",
                   "ORCA_BITBUCKET_ACCESS_TOKEN", "ORCA_BITBUCKET_API_TOKEN"}) {
    options.env_override.erase(key);
    if (options.inherit_env) options.env_unset.emplace_back(key);
  }
}

proc::ExecOptions chat_environment(const ShellPolicy& policy) {
  auto shell = login_environment();
  proc::ExecOptions options;
  auto& env = options.env_override;
  if (shell && policy.inherit_all) {
    options.inherit_env = false;
    env = *shell;
  } else if (shell) {
    auto selected = policy.names;
    selected.insert({"LANG", "LC_ALL", "LC_CTYPE", "SSH_AUTH_SOCK"});
    for (const auto& name : selected) {
      if (auto it = shell->find(name); it != shell->end()) env[name] = it->second;
    }
  }
  env["PATH"] = search_path(shell);
  strip_parent_session(options);
  return options;
}

std::string launch_variable(const proc::ExecOptions& options, const std::string& key) {
  if (auto it = options.env_override.find(key); it != options.env_override.end()) return it->second;
  if (options.inherit_env && std::find(options.env_unset.begin(), options.env_unset.end(), key) == options.env_unset.end()) {
    if (auto value = std::getenv(key.c_str())) return value;
  }
  return {};
}

}  // namespace sunshine::agents
