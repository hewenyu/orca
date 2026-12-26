#pragma once

#include "common/json_canon.hpp"
#include "orchestration/worker_dock.hpp"

#include <atomic>
#include <condition_variable>
#include <functional>
#include <future>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::agents {

// Loopback HTTP agent hook receiver for Antigravity, Codex, and Claude Code TUI hooks.
class AgentHookServer {
 public:
  AgentHookServer(std::string profile_dir, orchestration::WorkerDock& dock);
  ~AgentHookServer();

  bool start();
  void stop();

  uint16_t port() const { return port_; }
  const std::string& token() const { return token_; }
  const std::string& endpoint_file() const { return endpoint_file_; }

  // Creates 0700 curl wrapper script that re-sources endpoint file on every hook invocation.
  std::string write_curl_hook_script(const std::string& provider, const std::string& event_path);

  // Encodes X-Orca-Agent-Hook-Meta as base64 of 0x1f-separated fields.
  static std::string encode_hook_meta(const std::vector<std::string>& fields);
  static std::vector<std::string> decode_hook_meta(const std::string& b64);

  // Replays offline hook events queued in <profile>/hook-spool/.
  void replay_offline_spool();

  // agentStatus.* RPCs + OSC 7501 hybrid status facet.
  json get_authority();
  json get_snapshot();
  void publish_activity(const std::string& key, json row);
  void restore_terminal_activity(const json& rows);
  void set_swarm_wait_parked(const std::string& session_id, bool parked);
  uint64_t subscribe_status(std::function<void(const json&)> cb);
  void unsubscribe_status(uint64_t id);

  // Direct handler testable without socket round-trip.
  std::string handle_hook_event(const std::string& path,
                                const std::string& body,
                                const std::map<std::string, std::string>& headers,
                                int& http_status,
                                std::string& content_type,
                                int client_fd = -1);

 private:
  void accept_loop();
  void handle_client(int fd);
  void notify_status();

  std::string profile_dir_;
  orchestration::WorkerDock& dock_;
  std::string token_;
  std::string endpoint_file_;
  std::string spool_dir_;
  int listen_fd_ = -1;
  uint16_t port_ = 0;
  std::atomic<bool> running_{false};
  std::thread accept_thread_;
  std::vector<std::future<void>> clients_;

  std::mutex mu_;
  std::map<std::string, json> statuses_;
  std::map<std::string, bool> swarm_wait_parked_;
  std::map<uint64_t, std::function<void(const json&)>> subs_;
  uint64_t next_sub_ = 1;
};

}  // namespace sunshine::agents
