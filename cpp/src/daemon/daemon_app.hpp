#pragma once

#include "agents/agent_hook_server.hpp"
#include "agents/agent_session_service.hpp"
#include "agents/attachment_store.hpp"
#include "agents/journal_engine.hpp"
#include "common/json_canon.hpp"
#include "daemon/rpc_git_files.hpp"
#include "daemon/rpc_server.hpp"
#include "daemon/rpc_terminal.hpp"
#include "daemon/rpc_workbench.hpp"
#include "net/http_ws_server.hpp"
#include "net/mobile_e2ee_listener.hpp"
#include "net/ndjson_unix.hpp"
#include "orchestration/orchestration_db.hpp"
#include "orchestration/personal_service.hpp"
#include "orchestration/rpc_orchestration.hpp"
#include "orchestration/two_layer_guard.hpp"
#include "orchestration/worker_dock.hpp"
#include "pty/pty_client.hpp"
#include "services/ai_vault_service.hpp"
#include "services/files_service.hpp"
#include "services/git_service.hpp"
#include "services/link_preview_service.hpp"
#include "services/ports_service.hpp"
#include "services/skills_service.hpp"
#include "services/trash_service.hpp"
#include "storage/catalog_store.hpp"
#include "storage/layout_store.hpp"
#include "storage/profile_store.hpp"
#include "storage/secret_vault.hpp"
#include "storage/session_store.hpp"
#include "storage/settings_store.hpp"

#include <array>
#include <atomic>
#include <future>
#include <map>
#include <vector>
#include <memory>
#include <mutex>
#include <string>

namespace sunshine::daemon {

struct DaemonConfig {
  std::string profile_dir;
  bool lan = false;
  uint16_t local_port = 0;  // 0 = ephemeral 127.0.0.1
};

class DaemonApp {
 public:
  explicit DaemonApp(DaemonConfig cfg);
  ~DaemonApp();

  // Returns 0 on clean start, 3 (brand::kSingleInstanceExitCode) on lock conflict, 1 on fatal error.
  int start();
  void stop();
  void wait_until_stopped(const std::atomic<bool>& requested);

  uint16_t local_port() const { return local_server_ ? local_server_->bound_port() : 0; }
  const std::string& auth_token() const { return auth_token_; }
  const std::string& profile_dir() const { return cfg_.profile_dir; }

 private:
  json dispatch_rpc(const std::string& method, const json& params, const RpcContext& ctx);
  void handle_local_ws_message(net::WsConnectionPtr conn, bool is_binary, std::string payload);
  void handle_unix_message(net::NdjsonConnPtr conn, const json& msg);
  json start_worker(const json& params, const orchestration::CallerIdentity& caller);
  void settle_worker(const std::string& session_id, bool recovering = false);
  void write_runtime_metadata();
  void remove_runtime_metadata();

  DaemonConfig cfg_;
  std::string auth_token_;
  std::string meta_path_;
  std::string lock_path_;
  std::string sock_path_;
  int lock_fd_ = -1;
  std::atomic<bool> stopping_{false};
  std::atomic<int> inflight_count_{0};
  static constexpr int kMaxInflight = 128;

  std::array<std::mutex, 31> worker_starts_;
  uint64_t worker_status_ = 0;
  std::mutex cancel_mu_;
  std::map<std::pair<uint64_t, std::string>, std::shared_ptr<std::atomic<bool>>> request_cancels_;
  std::mutex waiters_mu_;
  std::vector<std::future<void>> waiters_;

  storage::ProfileStore profile_;
  storage::SettingsStore settings_;
  storage::CatalogStore catalog_;
  storage::LayoutStore layout_;
  storage::SessionStore session_;
  storage::SecretVault secrets_;

  services::FilesService files_;
  services::TrashService trash_;
  services::GitService git_;
  services::PortsService ports_;
  services::LinkPreviewService links_;
  services::SkillsService skills_;
  services::AiVaultService vault_;

  orchestration::OrchestrationDb orch_db_;
  orchestration::TwoLayerGuard two_layer_guard_;
  orchestration::PersonalService personal_;
  orchestration::WorkerDock dock_;
  orchestration::RpcOrchestration rpc_orch_;

  agents::JournalEngine journal_;
  agents::AttachmentStore attachments_;
  agents::AgentHookServer hook_server_;
  agents::AgentSessionService agent_sessions_;

  pty::PtyClient pty_client_;
  RpcSubscriptionTable subs_;
  std::unique_ptr<net::MobileE2eeListener> mobile_;
  std::unique_ptr<RpcWorkbench> rpc_workbench_;
  std::unique_ptr<RpcGitFiles> rpc_git_files_;
  std::unique_ptr<RpcTerminal> rpc_terminal_;
  std::unique_ptr<net::HttpWsServer> local_server_;
  std::unique_ptr<net::NdjsonUnixServer> unix_server_;
};

}  // namespace sunshine::daemon
