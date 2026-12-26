#include "common/brand.hpp"
#include "daemon/daemon_app.hpp"
#include "net/http_ws_server.hpp"

#include <unistd.h>

#include <filesystem>
#include <string>

extern void report_failure(const char* file, int line, const std::string& expr);
#define CHECK(cond) do { if (!(cond)) report_failure(__FILE__, __LINE__, #cond); } while (0)

void run_http_ws_local_tests() {
  using namespace sunshine;
  namespace fs_std = std::filesystem;

  // Guard order on /local-health and /local-ws.
  net::HttpRequest req;
  req.remote_ip = "127.0.0.1";
  req.local_ip = "127.0.0.1";
  CHECK(net::verify_local_desktop_request(req, "") == 404);
  req.remote_ip = "127.0.0.2";
  CHECK(net::verify_local_desktop_request(req, "tok") == 403);
  req.remote_ip = "127.0.0.1";
  req.headers["origin"] = "https://evil.example";
  CHECK(net::verify_local_desktop_request(req, "tok") == 403);
  req.headers.erase("origin");
  CHECK(net::verify_local_desktop_request(req, "tok") == 401);
  req.headers["authorization"] = "Bearer tok";
  CHECK(net::verify_local_desktop_request(req, "tok") == 200);

  // Single-instance flock conflict exits with code 3.
  std::string tmp = "/tmp/sunshine-cpp-test-daemon-" + std::to_string(::getpid());
  fs_std::remove_all(tmp);
  daemon::DaemonConfig cfg{tmp, false, 0};
  daemon::DaemonApp d1(cfg);
  CHECK(d1.start() == 0);
  CHECK(d1.local_port() > 0);
  daemon::DaemonApp d2(cfg);
  CHECK(d2.start() == brand::kSingleInstanceExitCode);
  d1.stop();
  fs_std::remove_all(tmp);
}
