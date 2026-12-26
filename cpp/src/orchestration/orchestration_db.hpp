#pragma once

#include "common/json_canon.hpp"
#include "storage/sqlite_db.hpp"

#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <vector>

namespace sunshine::orchestration {

struct DispatchContext {
  std::string dispatch_id;
  std::string run_id;
  std::string task_id;
  int depth = 1;
  std::string coordinator_address;
  std::string assignee_orca_session_id;
  std::string assignee_handle;
  std::string assignee_pane_key;
  std::string process_incarnation;
  std::string slot_id;
  std::string worktree_id;
  std::string status;  // pending | dispatched | completed | failed | circuit_broken
  std::string outcome;
  std::string summary;
  int64_t created_at = 0;
  int64_t updated_at = 0;

  bool is_chat_worker() const {
    return !assignee_orca_session_id.empty() && assignee_handle == "structured-agent-session-" + assignee_orca_session_id;
  }
};

struct CallerIdentity {
  std::string kind;  // "desktop" | "cli" | "terminal" | "chat" | "mobile"
  std::string orca_session_id;
  std::string handle;
  std::string pane_key;
  std::string process_incarnation;
};

class OrchestrationDb {
 public:
  explicit OrchestrationDb(std::string profile_dir);
  bool open();

  storage::SqliteDb& db() { return db_; }
  const std::string& db_path() const { return db_path_; }

  // Runs & tasks
  json create_run(const json& params);
  json list_runs();
  std::optional<json> get_run(const std::string& run_id);
  json create_task(const json& params);
  json update_task(const json& params);
  json list_tasks(const std::string& run_id = "");

  // Dispatch contexts (used by TwoLayerGuard across BOTH active & settled rows)
  bool insert_dispatch(const DispatchContext& ctx);
  bool update_dispatch_status(const std::string& dispatch_id,
                              const std::string& status,
                              const std::string& outcome = "",
                              const std::string& summary = "");
  std::optional<DispatchContext> find_dispatch(const std::string& dispatch_id);
  std::optional<DispatchContext> find_l2_dispatch_for_caller(const CallerIdentity& caller);
  std::vector<DispatchContext> list_dispatches(const std::string& run_id = "");

  // Messages & deliveries
  json record_message(const std::string& id,
                      const std::string& run_id,
                      const std::string& from_addr,
                      const std::string& to_addr,
                      const std::string& type,
                      const std::string& subject,
                      const std::string& body,
                      const std::string& reply_to = "",
                      const std::string& dispatch_id = "");
  std::optional<json> message_header(const std::string& id);
  json list_inbox(const std::string& recipient, bool unread_only = false);
  bool acknowledge_message(const std::string& message_id, const std::string& recipient);

  // Decision gates
  json create_gate(const std::string& id,
                   const std::string& run_id,
                   const std::string& question,
                   const std::string& from_addr,
                   const std::string& to_addr);
  json answer_gate(const std::string& gate_id, const std::string& answer);
  json list_gates(const std::string& run_id = "");

  // Mutation receipts (idempotent --retry-request)
  std::optional<json> get_receipt(const std::string& request_id);
  void save_receipt(const std::string& request_id, const std::string& method, const json& response);

  // Trigger-maintained worker_dock_facts & monotonic revision
  int64_t worker_dock_revision();
  json read_worker_dock(int64_t since_revision = 0);
  bool acknowledge_worker_dock(const std::map<std::string, int64_t>& settlements, bool acknowledged);

 private:
  void ensure_schema();
  static DispatchContext row_to_dispatch(storage::Stmt& st);

  std::string profile_dir_;
  std::string db_path_;
  storage::SqliteDb db_;
};

}  // namespace sunshine::orchestration
