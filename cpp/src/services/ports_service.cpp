#include "services/ports_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/process.hpp"

#include <arpa/inet.h>
#include <dirent.h>
#include <netinet/in.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <map>
#include <set>
#include <sstream>

namespace sunshine::services {
namespace {

std::string decode_proc_ip(const std::string& hex, bool ipv6) {
  if (!ipv6) {
    if (hex.size() != 8) return "0.0.0.0";
    unsigned long addr = std::stoul(hex, nullptr, 16);
    struct in_addr in {};
    in.s_addr = static_cast<uint32_t>(addr);
    char buf[INET_ADDRSTRLEN]{};
    return ::inet_ntop(AF_INET, &in, buf, sizeof(buf)) ? std::string(buf) : "0.0.0.0";
  }
  if (hex.size() != 32) return "::";
  struct in6_addr in6 {};
  for (int word = 0; word < 4; ++word) {
    unsigned long w = std::stoul(hex.substr(word * 8, 8), nullptr, 16);
    uint32_t u = static_cast<uint32_t>(w);
    std::memcpy(&in6.s6_addr[word * 4], &u, 4);
  }
  char buf[INET6_ADDRSTRLEN]{};
  return ::inet_ntop(AF_INET6, &in6, buf, sizeof(buf)) ? std::string(buf) : "::";
}

#ifdef __linux__
std::vector<ListeningPort> scan_linux_ports() {
  std::map<uint64_t, std::pair<std::string, int>> inode_to_addr;
  auto read_tcp = [&](const char* path, bool ipv6) {
    std::ifstream ifs(path);
    std::string line;
    std::getline(ifs, line);  // header
    while (std::getline(ifs, line)) {
      std::istringstream iss(line);
      std::string slot, local, rem, state;
      if (!(iss >> slot >> local >> rem >> state)) continue;
      if (state != "0A") continue;  // TCP_LISTEN
      std::string dummy;
      for (int i = 0; i < 5; ++i) iss >> dummy;
      uint64_t inode = 0;
      if (!(iss >> inode) || inode == 0) continue;
      auto colon = local.rfind(':');
      if (colon == std::string::npos) continue;
      int port = static_cast<int>(std::stoul(local.substr(colon + 1), nullptr, 16));
      std::string addr = decode_proc_ip(local.substr(0, colon), ipv6);
      inode_to_addr[inode] = {addr, port};
    }
  };
  read_tcp("/proc/net/tcp", false);
  read_tcp("/proc/net/tcp6", true);

  std::vector<ListeningPort> result;
  std::set<std::string> seen;
  DIR* proc_dir = ::opendir("/proc");
  if (!proc_dir) return result;
  while (struct dirent* ent = ::readdir(proc_dir)) {
    std::string name(ent->d_name);
    if (name.empty() || !std::all_of(name.begin(), name.end(), ::isdigit)) continue;
    int pid = std::stoi(name);
    std::string fd_dir = "/proc/" + name + "/fd";
    DIR* fdd = ::opendir(fd_dir.c_str());
    if (!fdd) continue;
    while (struct dirent* fd_ent = ::readdir(fdd)) {
      if (fd_ent->d_name[0] == '.') continue;
      std::string link_path = fd_dir + "/" + fd_ent->d_name;
      char target[256];
      ssize_t n = ::readlink(link_path.c_str(), target, sizeof(target) - 1);
      if (n <= 0) continue;
      target[n] = '\0';
      if (std::strncmp(target, "socket:[", 8) != 0) continue;
      uint64_t ino = std::strtoull(target + 8, nullptr, 10);
      auto it = inode_to_addr.find(ino);
      if (it == inode_to_addr.end()) continue;
      std::string key = std::to_string(pid) + ":" + std::to_string(it->second.second) + ":" + it->second.first;
      if (!seen.insert(key).second) continue;

      ListeningPort lp;
      lp.port = it->second.second;
      lp.address = it->second.first;
      lp.pid = pid;
      if (auto comm = fs::read_file("/proc/" + name + "/comm", 256)) {
        lp.process_name = trim(*comm);
      }
      if (auto cmd = fs::read_file("/proc/" + name + "/cmdline", 4096)) {
        for (char& c : *cmd) {
          if (c == '\0') c = ' ';
        }
        lp.command_line = trim(*cmd);
      }
      char cwd_buf[4096];
      ssize_t cn = ::readlink(("/proc/" + name + "/cwd").c_str(), cwd_buf, sizeof(cwd_buf) - 1);
      if (cn > 0) {
        cwd_buf[cn] = '\0';
        lp.cwd = cwd_buf;
      }
      result.push_back(std::move(lp));
    }
    ::closedir(fdd);
  }
  ::closedir(proc_dir);
  std::sort(result.begin(), result.end(), [](const ListeningPort& a, const ListeningPort& b) {
    if (a.port != b.port) return a.port < b.port;
    return a.pid < b.pid;
  });
  return result;
}
#endif

#ifdef __APPLE__
std::vector<ListeningPort> scan_macos_ports() {
  std::vector<ListeningPort> result;
  auto res = proc::run_sync("lsof", {"-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"}, {.timeout_ms = 5000});
  if (res.exit_code != 0 && res.stdout_data.empty()) return result;
  std::istringstream iss(res.stdout_data);
  std::string line;
  int cur_pid = 0;
  std::string cur_cmd;
  std::set<std::string> seen;
  while (std::getline(iss, line)) {
    if (line.empty()) continue;
    char tag = line[0];
    std::string val = line.substr(1);
    if (tag == 'p') {
      cur_pid = std::stoi(val);
      cur_cmd.clear();
    } else if (tag == 'c') {
      cur_cmd = val;
    } else if (tag == 'n' && cur_pid > 0) {
      auto colon = val.rfind(':');
      if (colon == std::string::npos) continue;
      int port = 0;
      try {
        port = std::stoi(val.substr(colon + 1));
      } catch (...) {
        continue;
      }
      std::string addr = val.substr(0, colon);
      std::string key = std::to_string(cur_pid) + ":" + std::to_string(port) + ":" + addr;
      if (!seen.insert(key).second) continue;
      ListeningPort lp;
      lp.port = port;
      lp.address = addr;
      lp.pid = cur_pid;
      lp.process_name = cur_cmd;
      result.push_back(std::move(lp));
    }
  }
  return result;
}
#endif

json port_to_json(const ListeningPort& p) {
  return json{
      {"port", p.port},
      {"address", p.address},
      {"pid", p.pid},
      {"processName", p.process_name},
      {"commandLine", p.command_line},
      {"cwd", p.cwd},
  };
}

}  // namespace

std::vector<ListeningPort> PortsService::list_listening_ports() const {
#ifdef __APPLE__
  return scan_macos_ports();
#elif defined(__linux__)
  return scan_linux_ports();
#else
  return {};
#endif
}

json PortsService::scan(const json& params) {
  std::string filter_cwd = params.value("worktreePath", params.value("cwd", ""));
  std::string filter_real = filter_cwd.empty() ? "" : fs::realpath_safe(filter_cwd);
  auto ports = list_listening_ports();
  json arr = json::array();
  for (const auto& p : ports) {
    if (!filter_real.empty() && !p.cwd.empty() && p.cwd.rfind(filter_real, 0) != 0) {
      continue;
    }
    arr.push_back(port_to_json(p));
  }
  return json{{"ports", arr}};
}

json PortsService::scan_host(const json& params) {
  auto ports = list_listening_ports();
  json arr = json::array();
  for (const auto& p : ports) arr.push_back(port_to_json(p));
  return json{{"ports", arr}};
}

json PortsService::kill_host(const json& params) {
  int port = params.value("port", 0);
  int pid = params.value("pid", 0);
  std::string sig_name = params.value("signal", "SIGTERM");
  int sig = (sig_name == "SIGKILL" || sig_name == "KILL") ? SIGKILL : SIGTERM;

  // Fresh live rescan before signalling so recycled PIDs or closed ports are never killed.
  auto live = list_listening_ports();
  bool matched = false;
  for (const auto& p : live) {
    if ((port > 0 && p.port == port) && (pid <= 0 || p.pid == pid)) {
      pid = p.pid;
      matched = true;
      break;
    }
    if (port <= 0 && pid > 0 && p.pid == pid) {
      matched = true;
      break;
    }
  }
  if (!matched || pid <= 1) {
    return json{{"ok", false}, {"error", {{"code", "port_not_found"}, {"message", "No matching live listening process"}}}};
  }
  if (::kill(pid, sig) != 0) {
    return json{{"ok", false}, {"error", {{"code", "kill_failed"}, {"message", std::strerror(errno)}}}};
  }
  return json{{"ok", true}, {"pid", pid}, {"signal", sig == SIGKILL ? "SIGKILL" : "SIGTERM"}};
}

json PortsService::probe_page(const json& params) {
  int port = params.value("port", 0);
  if (port <= 0 || port > 65535) {
    return json{{"ok", false}, {"error", {{"code", "invalid_port"}, {"message", "Port out of range"}}}};
  }
  int fd = ::socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return json{{"ok", false}};
  struct timeval tv {1, 500000};
  ::setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  ::setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
  struct sockaddr_in sa {};
  sa.sin_family = AF_INET;
  sa.sin_port = htons(static_cast<uint16_t>(port));
  ::inet_pton(AF_INET, "127.0.0.1", &sa.sin_addr);
  if (::connect(fd, reinterpret_cast<struct sockaddr*>(&sa), sizeof(sa)) != 0) {
    ::close(fd);
    return json{{"ok", false}, {"reachable", false}};
  }
  std::string req = "GET / HTTP/1.1\r\nHost: 127.0.0.1:" + std::to_string(port) +
                    "\r\nConnection: close\r\n\r\n";
  (void)::send(fd, req.data(), req.size(), 0);
  std::string resp;
  char buf[4096];
  while (resp.size() < 65536) {
    ssize_t n = ::recv(fd, buf, sizeof(buf), 0);
    if (n <= 0) break;
    resp.append(buf, static_cast<size_t>(n));
  }
  ::close(fd);
  int status = 0;
  auto sp = resp.find(' ');
  if (sp != std::string::npos && sp + 4 <= resp.size()) {
    try {
      status = std::stoi(resp.substr(sp + 1, 3));
    } catch (...) {
    }
  }
  std::string title;
  std::string lower = resp;
  std::transform(lower.begin(), lower.end(), lower.begin(), ::tolower);
  auto t1 = lower.find("<title");
  if (t1 != std::string::npos) {
    auto gt = lower.find('>', t1);
    auto t2 = lower.find("</title>", gt == std::string::npos ? t1 : gt);
    if (gt != std::string::npos && t2 != std::string::npos && t2 > gt + 1) {
      title = trim(resp.substr(gt + 1, t2 - gt - 1));
    }
  }
  return json{{"ok", true}, {"reachable", true}, {"status", status}, {"title", title}};
}

}  // namespace sunshine::services
