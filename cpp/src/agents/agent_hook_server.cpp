#include "agents/agent_hook_server.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <arpa/inet.h>
#include <dirent.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

#include <algorithm>
#include <chrono>
#include <cerrno>
#include <cstring>
#include <sstream>

namespace sunshine::agents {
namespace {

std::string lower_str(std::string_view s) {
  std::string out(s);
  std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return out;
}

bool agy_presence_lock_exists(const std::string& app_data, const std::string& cid) {
  if (app_data.empty() || cid.empty()) return true;
  return fs::path_exists(fs::join_path(app_data, "presence/" + cid + ".lock"));
}

}  // namespace

AgentHookServer::AgentHookServer(std::string profile_dir, orchestration::WorkerDock& dock)
    : profile_dir_(std::move(profile_dir)),
      dock_(dock),
      token_(crypto::base64url_encode(crypto::random_bytes(24))),
      endpoint_file_(fs::join_path(profile_dir_, "agent-hook-endpoint.sh")),
      spool_dir_(fs::join_path(profile_dir_, "hook-spool")) {}

AgentHookServer::~AgentHookServer() { stop(); }

std::string AgentHookServer::encode_hook_meta(const std::vector<std::string>& fields) {
  std::string joined;
  for (size_t i = 0; i < fields.size(); ++i) {
    if (i > 0) joined.push_back('\x1f');
    joined += fields[i];
  }
  std::vector<uint8_t> raw(joined.begin(), joined.end());
  return crypto::base64_encode(raw);
}

std::vector<std::string> AgentHookServer::decode_hook_meta(const std::string& b64) {
  auto raw = crypto::base64_decode(b64);
  if (!raw) return {};
  std::string s(raw->begin(), raw->end());
  std::vector<std::string> out;
  size_t start = 0;
  while (true) {
    auto sep = s.find('\x1f', start);
    if (sep == std::string::npos) {
      out.push_back(s.substr(start));
      break;
    }
    out.push_back(s.substr(start, sep - start));
    start = sep + 1;
  }
  return out;
}

bool AgentHookServer::start() {
  if (running_.load()) return true;
  fs::ensure_dir(profile_dir_, 0700);
  fs::ensure_dir(spool_dir_, 0700);

  int fd = ::socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  int one = 1;
  ::setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
  struct sockaddr_in sa {};
  sa.sin_family = AF_INET;
  sa.sin_port = 0;
  ::inet_pton(AF_INET, "127.0.0.1", &sa.sin_addr);
  if (::bind(fd, reinterpret_cast<struct sockaddr*>(&sa), sizeof(sa)) != 0 || ::listen(fd, 64) != 0) {
    ::close(fd);
    return false;
  }
  socklen_t len = sizeof(sa);
  if (::getsockname(fd, reinterpret_cast<struct sockaddr*>(&sa), &len) == 0) {
    port_ = ntohs(sa.sin_port);
  }
  listen_fd_ = fd;
  running_.store(true);

  std::string env_content = "SUNSHINE_AGENT_HOOK_PORT=" + std::to_string(port_) + "\n"
                            "SUNSHINE_AGENT_HOOK_TOKEN=" + token_ + "\n"
                            "ORCA_AGENT_HOOK_PORT=" + std::to_string(port_) + "\n"
                            "ORCA_AGENT_HOOK_TOKEN=" + token_ + "\n";
  fs::write_file_atomic(endpoint_file_, env_content, 0600);
  replay_offline_spool();

  accept_thread_ = std::thread([this]() { accept_loop(); });
  return true;
}

void AgentHookServer::stop() {
  if (!running_.exchange(false)) return;
  if (listen_fd_ >= 0) ::shutdown(listen_fd_, SHUT_RDWR);
  if (accept_thread_.joinable()) accept_thread_.join();
  if (listen_fd_ >= 0) ::close(listen_fd_);
  listen_fd_ = -1;
  clients_.clear();
}

std::string AgentHookServer::write_curl_hook_script(const std::string& provider, const std::string& event_path) {
  std::string hooks_dir = fs::join_path(profile_dir_, "hooks");
  fs::ensure_dir(hooks_dir, 0700);
  std::string script_path = fs::join_path(hooks_dir, provider + "-hook.sh");
  // Pitfall #31: 0700 script re-sourcing endpoint file on every event and using curl -K config file.
  std::string script =
      "#!/bin/sh\n"
      "set -eu\n"
      "EP='" + endpoint_file_ + "'\n"
      "if [ -f \"$EP\" ]; then . \"$EP\"; fi\n"
      "CFG=$(mktemp)\n"
      "trap 'rm -f \"$CFG\"' EXIT\n"
      "chmod 0600 \"$CFG\"\n"
      "BODY=$(cat)\n"
      "if [ -z \"${ORCA_AGENT_HOOK_PORT:-}\" ] || [ -z \"${ORCA_AGENT_HOOK_TOKEN:-}\" ]; then\n"
      "  mkdir -p '" + spool_dir_ + "'\n"
      "  printf '%s\\n' \"$BODY\" > '" + spool_dir_ + "/'$(date +%s%N)-" + provider + ".json\n"
      "  exit 0\n"
      "fi\n"
      "printf 'header = \"X-Orca-Agent-Hook-Token: %s\"\\n' \"$ORCA_AGENT_HOOK_TOKEN\" > \"$CFG\"\n"
      "printf 'header = \"Content-Type: application/json\"\\n' >> \"$CFG\"\n"
      "printf '%s' \"$BODY\" | curl -sS --max-time 125 -K \"$CFG\" --data-binary @- "
      "\"http://127.0.0.1:${ORCA_AGENT_HOOK_PORT}" + event_path + "\" || true\n";
  fs::write_file_atomic(script_path, script, 0700);
  return script_path;
}

void AgentHookServer::replay_offline_spool() {
  DIR* dir = ::opendir(spool_dir_.c_str());
  if (!dir) return;
  while (struct dirent* ent = ::readdir(dir)) {
    std::string n(ent->d_name);
    if (!n.ends_with(".json")) continue;
    std::string p = fs::join_path(spool_dir_, n);
    if (auto body = fs::read_file(p, 512 * 1024)) {
      int st = 0;
      std::string ct;
      std::map<std::string, std::string> hdrs{{"x-orca-agent-hook-token", token_}};
      auto path = n.ends_with("-codex.json") ? "/hook/codex" :
                  n.ends_with("-agy.json") || n.ends_with("-antigravity.json") ? "/hook/antigravity" : "/hook/claude";
      try {
        handle_hook_event(path, *body, hdrs, st, ct);
      } catch (const json::exception&) {
      }
    }
    ::unlink(p.c_str());
  }
  ::closedir(dir);
}

void AgentHookServer::accept_loop() {
  while (running_.load()) {
    pollfd socket{listen_fd_, POLLIN, 0};
    if (::poll(&socket, 1, 200) <= 0 || !running_.load()) continue;
    int cfd = ::accept(listen_fd_, nullptr, nullptr);
    if (cfd < 0) continue;
    std::erase_if(clients_, [](auto& client) {
      return client.wait_for(std::chrono::seconds(0)) == std::future_status::ready;
    });
    try {
      clients_.push_back(std::async(std::launch::async, [this, cfd] {
        try {
          handle_client(cfd);
        } catch (const std::exception&) {
        }
        ::close(cfd);
      }));
    } catch (const std::system_error&) {
      ::close(cfd);
    }
  }
}

void AgentHookServer::handle_client(int fd) {
  std::string raw;
  char buf[8192];
  size_t content_len = 0;
  size_t header_end = std::string::npos;
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(5);
  while (raw.size() < 2 * 1024 * 1024) {
    if (!running_.load() || std::chrono::steady_clock::now() >= deadline) return;
    pollfd socket{fd, POLLIN, 0};
    int ready = ::poll(&socket, 1, 100);
    if (ready == 0 || (ready < 0 && errno == EINTR)) continue;
    if (ready < 0) return;
    ssize_t n = ::recv(fd, buf, sizeof(buf), 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return;
    raw.append(buf, static_cast<size_t>(n));
    if (header_end == std::string::npos) {
      header_end = raw.find("\r\n\r\n");
      if (header_end != std::string::npos) {
        std::istringstream hs(raw.substr(0, header_end));
        std::string line;
        while (std::getline(hs, line)) {
          std::string l = lower_str(line);
          if (l.starts_with("content-length:")) {
            try {
              content_len = std::stoull(trim(l.substr(15)));
            } catch (const std::exception&) {
              return;
            }
            if (content_len > 2 * 1024 * 1024) return;
          }
        }
      }
    }
    if (header_end != std::string::npos && raw.size() >= header_end + 4 + content_len) break;
  }
  if (header_end == std::string::npos || raw.size() < header_end + 4 + content_len) return;
  std::string header_part = raw.substr(0, header_end);
  std::string body = raw.substr(header_end + 4, content_len);
  std::istringstream hs(header_part);
  std::string req_line;
  std::getline(hs, req_line);
  std::istringstream rls(req_line);
  std::string method, path;
  rls >> method >> path;

  std::map<std::string, std::string> headers;
  std::string line;
  while (std::getline(hs, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    auto col = line.find(':');
    if (col != std::string::npos) {
      headers[lower_str(trim(line.substr(0, col)))] = trim(line.substr(col + 1));
    }
  }

  int status = 200;
  std::string content_type = "application/json";
  std::string resp_body = handle_hook_event(path, body, headers, status, content_type, fd);
  std::string resp = "HTTP/1.1 " + std::to_string(status) + " OK\r\n"
                     "Content-Type: " + content_type + "\r\n"
                     "Content-Length: " + std::to_string(resp_body.size()) + "\r\n"
                     "Connection: close\r\n\r\n" + resp_body;
  (void)::send(fd, resp.data(), resp.size(), 0);
}

std::string AgentHookServer::handle_hook_event(const std::string& path,
                                               const std::string& body,
                                               const std::map<std::string, std::string>& headers,
                                               int& http_status,
                                               std::string& content_type,
                                               int client_fd) {
  http_status = 200;
  content_type = "application/json";

  auto tok_it = headers.find("x-orca-agent-hook-token");
  if (tok_it == headers.end() || !crypto::constant_time_equal(tok_it->second, token_)) {
    http_status = 401;
    return R"({"error":"unauthorized"})";
  }

  json payload = json::parse(body, nullptr, false);
  if (payload.is_discarded() || !payload.is_object()) payload = json::object();

  std::string session_id = payload.value("session_id", payload.value("sessionId", ""));
  std::string event = payload.value("hook_event_name", payload.value("event", ""));
  if (auto mit = headers.find("x-orca-agent-hook-meta"); mit != headers.end()) {
    auto fields = decode_hook_meta(mit->second);
    if (session_id.empty() && !fields.empty()) session_id = fields[0];
  }

  if (path == "/hook/antigravity") {
    // Pitfall #14: Ignore /btw side chats when <appData>/presence/<cid>.lock is absent.
    std::string app_data = payload.value("app_data_dir", "");
    std::string cid = payload.value("conversation_id", session_id);
    if (!app_data.empty() && !cid.empty() && !agy_presence_lock_exists(app_data, cid)) {
      return "";
    }
    if (event == "PreToolUse") {
      // Pitfall #13: agy PreToolUse MUST output 0 bytes to stdout.
      if (payload.value("tool_name", "") == "swarm_wait") {
        set_swarm_wait_parked(cid, true);
      }
      content_type = "text/plain";
      return "";
    }
    if (event == "Stop") {
      bool parked = false;
      {
        std::lock_guard<std::mutex> lk(mu_);
        parked = swarm_wait_parked_[cid];
        // Pitfall #14: Latch swarmWaitParked keeps state 'working' even when fullyIdle: true.
        statuses_[cid] = json{
            {"sessionId", cid},
            {"provider", "antigravity"},
            {"state", parked ? "working" : "idle"},
            {"updatedAt", now_epoch_ms()},
        };
      }
      notify_status();
      // Pitfall #13: agy Stop MUST output {"decision":""}.
      return R"({"decision":""})";
    }
    {
      std::lock_guard<std::mutex> lk(mu_);
      statuses_[cid] = json{
          {"sessionId", cid},
          {"provider", "antigravity"},
          {"state", "working"},
          {"updatedAt", now_epoch_ms()},
      };
    }
    notify_status();
    return "{}";
  }

  if (path == "/hook/claude" && event == "PermissionRequest") {
    if (client_fd < 0 || !running_.load()) return "{}";
    std::string aid = "perm_" + generate_uuid_v4().substr(0, 8);
    auto done_mu = std::make_shared<std::mutex>();
    auto cv = std::make_shared<std::condition_variable>();
    auto answered = std::make_shared<bool>(false);
    auto decision = std::make_shared<json>();

    orchestration::PendingApproval pa;
    pa.approval_id = aid;
    pa.session_id = session_id;
    pa.tool_name = payload.value("tool_name", "tool");
    pa.request = payload;
    pa.answer_cb = [done_mu, cv, answered, decision](const json& ans) {
      std::lock_guard<std::mutex> lk(*done_mu);
      std::string sel = ans.value("selectedOptionId", ans.value("decision", "deny"));
      if (sel == "allow" || sel == "approve") {
        *decision = json{{"behavior", "allow"}};
      } else {
        *decision = json{{"behavior", "deny"}, {"message", "Denied by operator"}};
      }
      *answered = true;
      cv->notify_all();
    };
    dock_.register_approval(pa);

    std::unique_lock<std::mutex> lk(*done_mu);
    auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(122);
    while (!*answered && running_.load() && std::chrono::steady_clock::now() < deadline) {
      pollfd socket{client_fd, POLLIN, 0};
      if (::poll(&socket, 1, 0) > 0) {
        char byte;
        if (::recv(client_fd, &byte, 1, MSG_PEEK | MSG_DONTWAIT) == 0 ||
            (socket.revents & (POLLERR | POLLHUP | POLLNVAL))) break;
      }
      cv->wait_for(lk, std::chrono::milliseconds(100));
    }
    auto response = *answered ? json{{"hookSpecificOutput", {{"hookEventName", "PermissionRequest"},
                                                             {"decision", *decision}}}} : json::object();
    lk.unlock();
    dock_.remove_approval(aid);
    return response.dump();
  }

  if (!session_id.empty()) {
    std::string state = "working";
    if (event == "Stop" || event == "SessionEnd" || event == "Notification") state = "idle";
    if (event == "PermissionRequest") state = "waiting_input";
    {
      std::lock_guard<std::mutex> lk(mu_);
      statuses_[session_id] = json{
          {"sessionId", session_id},
          {"provider", path.find("codex") != std::string::npos ? "codex" : "claude"},
          {"state", state},
          {"event", event},
          {"updatedAt", now_epoch_ms()},
      };
    }
    notify_status();
  }
  return "{}";
}

json AgentHookServer::get_authority() {
  return json{{"authority", "hybrid-hook-osc7501"}, {"port", port_}, {"running", running_.load()}};
}

void AgentHookServer::publish_activity(const std::string& key, json row) {
  {
    std::lock_guard lock(mu_);
    if (row.is_null()) {
      if (!statuses_.erase(key)) return;
    } else {
      auto now = now_epoch_ms();
      auto prior = statuses_.find(key);
      bool same_state = prior != statuses_.end() && prior->second["state"] == row["state"] &&
                        prior->second.value("turnStartedAt", int64_t{}) == row.value("turnStartedAt", int64_t{});
      row["stateStartedAt"] = same_state ? prior->second.value("stateStartedAt", now) : now;
      row["stateHistory"] = json::array();
      row["firstStateStartedAt"] = now;
      if (prior != statuses_.end()) {
        const auto& old = prior->second;
        row["firstStateStartedAt"] = old.value("firstStateStartedAt", now);
        auto& history = row["stateHistory"];
        history = old.value("stateHistory", json::array());
        if (!same_state) {
          json entry = {{"state", old.at("state")}, {"prompt", old.value("prompt", "")},
                        {"startedAt", old.at("stateStartedAt")}, {"observedAt", old.at("stateStartedAt")}};
          if (old.contains("mainAgent")) entry["mainAgent"] = old.at("mainAgent");
          history.push_back(std::move(entry));
          if (history.size() > 20) history.erase(history.begin());
        }
      }
      if (!row.contains("prompt")) row["prompt"] = "";
      row["connectionId"] = nullptr;
      row["receivedAt"] = row["updatedAt"] = now;
      statuses_[key] = std::move(row);
    }
  }
  notify_status();
}

json AgentHookServer::get_snapshot() {
  std::lock_guard<std::mutex> lk(mu_);
  json items = json::array();
  for (const auto& [_, st] : statuses_) items.push_back(st);
  return items;
}

void AgentHookServer::restore_terminal_activity(const json& rows) {
  if (!rows.is_object()) return;
  {
    std::lock_guard lock(mu_);
    auto removed = std::erase_if(statuses_, [](const auto& item) { return item.first.starts_with("osc:"); });
    if (!removed && rows.empty()) return;
    auto now = now_epoch_ms();
    for (auto& [id, record] : rows.items()) {
      json row = record;
      row["stateStartedAt"] = row.at("mainAgent").value("stateStartedAt", now);
      row["stateHistory"] = json::array();
      row["firstStateStartedAt"] = row["stateStartedAt"];
      row["connectionId"] = nullptr;
      row["receivedAt"] = row["updatedAt"] = now;
      statuses_["osc:" + id] = std::move(row);
    }
  }
  notify_status();
}

void AgentHookServer::set_swarm_wait_parked(const std::string& session_id, bool parked) {
  std::lock_guard<std::mutex> lk(mu_);
  swarm_wait_parked_[session_id] = parked;
}

uint64_t AgentHookServer::subscribe_status(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lk(mu_);
  uint64_t id = next_sub_++;
  subs_[id] = std::move(cb);
  return id;
}

void AgentHookServer::unsubscribe_status(uint64_t id) {
  std::lock_guard<std::mutex> lk(mu_);
  subs_.erase(id);
}

void AgentHookServer::notify_status() {
  json snap;
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lk(mu_);
    json items = json::array();
    for (const auto& [_, st] : statuses_) items.push_back(st);
    snap = json{{"rows", items}, {"statuses", items}};
    for (const auto& [_, cb] : subs_) cbs.push_back(cb);
  }
  for (const auto& cb : cbs) {
    if (cb) cb(snap);
  }
}

}  // namespace sunshine::agents
