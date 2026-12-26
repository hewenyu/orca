#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "daemon/daemon_app.hpp"
#include "pty/pty_host.hpp"

#include <atomic>
#include <csignal>
#include <cstring>
#include <string>

namespace {
std::atomic<bool> g_stop{false};
sunshine::daemon::DaemonApp* g_app = nullptr;
void handle_signal(int) {
  g_stop.store(true);
  if (g_app) g_app->stop();
}
}  // namespace

int main(int argc, char** argv) {
  bool pty_host = false;
  bool lan = false;
  std::string profile_dir = sunshine::fs::default_profile_dir();

  for (int i = 1; i < argc; ++i) {
    std::string a = argv[i];
    if (a == "--pty-host") pty_host = true;
    else if (a == "--lan") lan = true;
    else if (a == "--profile" && i + 1 < argc) profile_dir = argv[++i];
    else if (a == "--user-data" && i + 1 < argc) profile_dir = argv[++i];
    else if (a == "--version") {
      std::printf("sunshined 1.0.0\n");
      return 0;
    }
  }

  std::signal(SIGPIPE, SIG_IGN);
  std::signal(SIGINT, handle_signal);
  std::signal(SIGTERM, handle_signal);

  if (pty_host) {
    return sunshine::pty::run_pty_host(profile_dir, g_stop);
  }

  sunshine::daemon::DaemonConfig cfg;
  cfg.profile_dir = profile_dir;
  cfg.lan = lan;
  sunshine::daemon::DaemonApp app(cfg);
  g_app = &app;
  std::signal(SIGINT, handle_signal);
  std::signal(SIGTERM, handle_signal);

  int rc = app.start();
  if (rc != 0) return rc;
  app.wait_until_stopped();
  return 0;
}
