#pragma once

#include "agents/agent_hook_server.hpp"
#include "agents/agy_acp_adapter.hpp"
#include "agents/attachment_store.hpp"
#include "agents/claude_stream_adapter.hpp"
#include "agents/codex_appserver_adapter.hpp"
#include "agents/journal_engine.hpp"
#include "agents/model_catalog.hpp"
#include "orchestration/worker_dock.hpp"
#include "storage/catalog_store.hpp"
#include "storage/session_store.hpp"
#include "storage/settings_store.hpp"

#include <array>
#include <chrono>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <thread>

namespace sunshine::agents {

class AgentSessionService {
 public:
  AgentSessionService(std::string profile_dir, JournalEngine& journal,
                      AttachmentStore& attachments, AgentHookServer& hooks,
                      orchestration::WorkerDock& dock, storage::CatalogStore& catalog,
                      storage::SessionStore& tabs, const storage::SettingsStore& settings);
  ~AgentSessionService();
  void start();
  void set_terminal_launcher(std::function<json(const json&)> launch) { launch_terminal_ = std::move(launch); }

  json dispatch_rpc(const std::string& method, const json& params, bool& handled,
                    const std::atomic<bool>* cancel = nullptr);
  bool deliver_chat_mail(const std::string& session_id, const json& mail_notice);
  void stop_all();

 private:
  struct SessionGate {
    std::mutex mutex;
    std::map<std::string, json> partial_answers;
    std::map<std::string, json> overrides;
  };

  static json failure(const std::string& code, const std::string& message);
  static json session_info(const SessionMeta& meta);
  static bool active(const SessionMeta& meta);
  static bool valid_mode(const std::string& agent, const std::string& mode);
  SessionGate& gate(const std::string& session_id);
  void record_activity(const std::string& session_id);
  json installed_agents();
  json read_catalog(const json& params, const std::atomic<bool>* cancel);
  json list_agents();
  json terminal_fork(const json& params);
  json conversation_row(const SessionMeta& meta);
  json read_conversation(const SessionMeta& meta, int limit);
  json conversation_rpc(const std::string& method, json params, bool& handled,
                        const std::atomic<bool>* cancel);
  void add_receipt(json& result, const json& params, const std::string& fingerprint, bool create);
  json options(const SessionMeta& meta);
  json provider_info(const SessionMeta& meta);
  json dispatch_session(const std::string& method, const json& params, bool& handled, bool replay_only = false,
                        const std::atomic<bool>* cancel = nullptr);
  json mutate(const std::string& method, const json& params);
  json create_session(const json& params);
  static json validate_message(const json& body, bool compact = false);
  json send_message(const json& params, bool from_queue = false, bool compact = false);
  json answer(const SessionMeta& meta, const json& params, const std::string& kind);
  json change_option(SessionMeta meta, const json& params);
  json rewind(const SessionMeta& meta, const json& params);
  json change_queue(const SessionMeta& meta, const std::string& method, const json& params);
  bool ensure_running(const SessionMeta& meta, std::string& err, bool* signed_out = nullptr);
  void stop_session(const SessionMeta& meta);
  void watch_queue();
  void schedule(const std::string& session_id, int64_t delay_ms = 0);
  void drain(const std::string& session_id);

  JournalEngine& journal_;
  AttachmentStore& attachments_;
  AgentHookServer& hooks_;
  orchestration::WorkerDock& dock_;
  storage::CatalogStore& catalog_;
  storage::SessionStore& tabs_;
  const storage::SettingsStore& settings_;
  ShellPolicy launch_policy() const;
  ModelCatalog models_;
  AgyAcpAdapter agy_;
  CodexAppServerAdapter codex_;
  ClaudeStreamAdapter claude_;
  std::array<SessionGate, 67> sessions_;
  std::function<json(const json&)> launch_terminal_;
  std::array<std::mutex, 67> operations_;
  std::mutex queue_mu_;
  std::condition_variable queue_cv_;
  std::map<std::string, std::chrono::steady_clock::time_point> ready_;
  bool stopping_ = false;
  uint64_t status_subscription_ = 0;
  std::thread queue_thread_;
};

}  // namespace sunshine::agents
