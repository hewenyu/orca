#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"

#include <unistd.h>

#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace {

std::string resolve_helper_bin(const std::string& self_dir) {
  std::string direct = sunshine::fs::join_path(self_dir, "v2/bin");
  if (sunshine::fs::is_directory(direct)) return direct;
#ifdef __APPLE__
  std::string parent = sunshine::fs::parent_dir(self_dir);
  std::string mac_bin = sunshine::fs::join_path(parent, "Resources/v2/bin");
  if (sunshine::fs::is_directory(mac_bin)) return mac_bin;
#endif
  return direct;
}

std::string build_clean_path(const std::string& prepend_dir) {
  std::string out = prepend_dir;
  if (const char* existing = std::getenv("PATH"); existing && existing[0] != '\0') {
    std::istringstream iss(existing);
    std::string seg;
    while (std::getline(iss, seg, ':')) {
      if (!seg.empty() && seg[0] == '/') {
        out.push_back(':');
        out += seg;
      }
    }
  }
  return out;
}

}  // namespace

// Native Sunshine launcher: ensures helper v2/bin is on PATH and execs sunshine-ui or sunshined.
int main(int argc, char** argv) {
  std::string self_dir = sunshine::proc::self_executable_dir();
  std::string helper_bin = resolve_helper_bin(self_dir);
  std::string ui_bin = sunshine::fs::join_path(self_dir, "sunshine-ui");
  if (!sunshine::fs::is_executable(ui_bin)) {
    std::string alt = sunshine::fs::join_path(self_dir, "../lib/sunshine/sunshine-ui");
    if (sunshine::fs::is_executable(alt)) ui_bin = alt;
  }

  if (sunshine::fs::is_executable(ui_bin)) {
    ::setenv("PATH", build_clean_path(helper_bin).c_str(), 1);
    std::string daemon_bin = sunshine::fs::join_path(helper_bin, "sunshined");
    if (!sunshine::fs::is_executable(daemon_bin)) {
      daemon_bin = sunshine::fs::join_path(self_dir, "sunshined");
    }
    if (sunshine::fs::is_executable(daemon_bin)) {
      ::setenv("SUNSHINE_DAEMON_PATH", daemon_bin.c_str(), 0);
    }
    std::vector<char*> exec_argv;
    exec_argv.push_back(const_cast<char*>(ui_bin.c_str()));
    for (int i = 1; i < argc; ++i) exec_argv.push_back(argv[i]);
    exec_argv.push_back(nullptr);
    ::execv(ui_bin.c_str(), exec_argv.data());
    std::perror("execv sunshine-ui failed");
    return 1;
  }

  std::string daemon_bin = sunshine::fs::join_path(helper_bin, "sunshined");
  if (!sunshine::fs::is_executable(daemon_bin)) {
    daemon_bin = sunshine::fs::join_path(self_dir, "sunshined");
  }
  if (sunshine::fs::is_executable(daemon_bin)) {
    std::vector<char*> exec_argv;
    exec_argv.push_back(const_cast<char*>(daemon_bin.c_str()));
    for (int i = 1; i < argc; ++i) exec_argv.push_back(argv[i]);
    exec_argv.push_back(nullptr);
    ::execv(daemon_bin.c_str(), exec_argv.data());
  }
  std::cerr << "Sunshine launcher could not find sunshine-ui or sunshined beside " << self_dir << "\n";
  return 1;
}
