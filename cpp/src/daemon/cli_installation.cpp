#include "daemon/rpc_workbench.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/utf_hash.hpp"

#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <unistd.h>

#include <cerrno>
#include <cstdlib>
#include <mutex>

namespace sunshine::daemon {
namespace {

struct CommandEntry {
  std::string state;
  std::string target;
  struct stat info{};
};

CommandEntry inspect_command(const std::string& path, const std::string& launcher) {
  CommandEntry entry{"conflict"};
  if (::lstat(path.c_str(), &entry.info) != 0) {
    if (errno == ENOENT) entry.state = "not_installed";
    return entry;
  }
  if (!S_ISLNK(entry.info.st_mode)) return entry;
  char target[PATH_MAX + 1];
  auto size = ::readlink(path.c_str(), target, sizeof(target));
  if (size < 0 || size > PATH_MAX) return entry;
  entry.target.assign(target, static_cast<size_t>(size));
  if (!is_valid_utf8(entry.target)) entry.target.clear();
  if (entry.target == launcher) entry.state = "installed";
  return entry;
}

bool restore_entry(const std::string& saved, const std::string& path) {
#ifdef __APPLE__
  return ::renamex_np(saved.c_str(), path.c_str(), RENAME_EXCL) == 0;
#else
  return ::renameat2(AT_FDCWD, saved.c_str(), AT_FDCWD, path.c_str(), RENAME_NOREPLACE) == 0;
#endif
}

std::string remove_command(const std::string& path, const CommandEntry& expected) {
  auto dir = fs::join_path(fs::parent_dir(path), ".sunshine-cli-XXXXXX");
  if (!::mkdtemp(dir.data())) return "Could not prepare to remove the CLI link.";
  auto saved = fs::join_path(dir, "command");
  std::string detail;
  if (::rename(path.c_str(), saved.c_str()) == 0) {
    auto actual = inspect_command(saved, expected.target);
    const bool matches = actual.state == "installed" &&
        actual.info.st_dev == expected.info.st_dev && actual.info.st_ino == expected.info.st_ino;
    if (!matches || ::unlink(saved.c_str()) != 0) {
      detail = matches ? "Could not remove the CLI link." : "The command changed during removal.";
      if (!restore_entry(saved, path)) return detail + " Original entry preserved at " + saved;
    }
  } else if (errno != ENOENT) {
    detail = "Could not move the CLI link for removal.";
  }
  ::rmdir(dir.c_str());
  return detail;
}

enum class Action { Status, Install, Remove };

json cli_command(Action action) {
  static std::mutex mutex;
  std::lock_guard lock(mutex);
  auto dir = fs::join_path(fs::home_dir(), ".local/bin");
  auto path = fs::join_path(dir, brand::kCliCommand);
  auto launcher = fs::join_path(proc::self_executable_dir(), brand::kCliCommand);
  auto entry = inspect_command(path, launcher);
  const bool supported = fs::is_executable(launcher);
  std::string detail;
  if (!supported) {
    entry.state = "unsupported";
    detail = "The CLI is missing beside the daemon.";
  } else if (action == Action::Install && entry.state == "not_installed") {
    if (!fs::ensure_dir(dir) || (::symlink(launcher.c_str(), path.c_str()) != 0 && errno != EEXIST)) {
      detail = "Could not create the CLI link.";
    }
    entry = inspect_command(path, launcher);
  } else if (action == Action::Remove && entry.state == "installed") {
    detail = remove_command(path, entry);
    entry = inspect_command(path, launcher);
  }
  if (entry.state == "conflict" && detail.empty()) {
    detail = "A different command or file occupies " + path + ". It has been left in place.";
  }
#ifdef __APPLE__
  constexpr auto platform = "darwin";
#else
  constexpr auto platform = "linux";
#endif
  json result{{"state", entry.state}, {"platform", platform}, {"commandName", brand::kCliCommand},
              {"commandPath", path}, {"pathDirectory", dir}, {"pathConfigured", nullptr},
              {"launcherPath", launcher}, {"path", path}, {"installMethod", "symlink"},
              {"supported", supported}, {"unsupportedReason", supported ? json(nullptr) : json("launcher_missing")},
              {"currentTarget", entry.target.empty() ? json(nullptr) : json(entry.target)},
              {"detail", detail.empty() ? json(nullptr) : json(detail)}};
  if (entry.state == "installed") result["target"] = entry.target;
  return result;
}

}  // namespace

json RpcWorkbench::cli_install_status() const { return cli_command(Action::Status); }
json RpcWorkbench::cli_install() { return cli_command(Action::Install); }
json RpcWorkbench::cli_uninstall() { return cli_command(Action::Remove); }

}  // namespace sunshine::daemon
