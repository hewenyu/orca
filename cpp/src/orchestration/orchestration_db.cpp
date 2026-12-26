#include "orchestration/orchestration_db.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

#include <algorithm>

namespace sunshine::orchestration {

OrchestrationDb::OrchestrationDb(std::string profile_dir)
    : profile_dir_(std::move(profile_dir)),
      db_path_(fs::join_path(profile_dir_, "orchestration.db")) {}

bool OrchestrationDb::open() {
  if (!fs::ensure_dir(profile_dir_, 0700)) return false;
  if (!db_.open(db_path_, false)) return false;
  ensure_schema();
  return true;
}

void OrchestrationDb::ensure_schema() {
  std::lock_guard<std::mutex> lk(db_.mutex());
  db_.exec(R"SQL(
    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      repo_path TEXT NOT NULL DEFAULT '',
      coordinator_address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      task_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      depends_on_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dispatch_contexts (
      dispatch_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL DEFAULT '',
      task_id TEXT NOT NULL DEFAULT '',
      depth INTEGER NOT NULL DEFAULT 1,
      coordinator_address TEXT NOT NULL DEFAULT '',
      assignee_orca_session_id TEXT NOT NULL DEFAULT '',
      assignee_handle TEXT NOT NULL DEFAULT '',
      assignee_pane_key TEXT NOT NULL DEFAULT '',
      process_incarnation TEXT NOT NULL DEFAULT '',
      slot_id TEXT NOT NULL DEFAULT '',
      worktree_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      outcome TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dispatch_session ON dispatch_contexts(assignee_orca_session_id);
    CREATE INDEX IF NOT EXISTS idx_dispatch_handle ON dispatch_contexts(assignee_handle);
    CREATE INDEX IF NOT EXISTS idx_dispatch_pane ON dispatch_contexts(assignee_pane_key);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL DEFAULT '',
      from_addr TEXT NOT NULL,
      to_addr TEXT NOT NULL,
      type TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      reply_to TEXT NOT NULL DEFAULT '',
      dispatch_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deliveries (
      message_id TEXT NOT NULL,
      recipient TEXT NOT NULL,
      acked INTEGER NOT NULL DEFAULT 0,
      delivered_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, recipient)
    );
    CREATE TABLE IF NOT EXISTS decision_gates (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL DEFAULT '',
      question TEXT NOT NULL,
      from_addr TEXT NOT NULL,
      to_addr TEXT NOT NULL,
      answer TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      answered_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS mutation_receipts (
      request_id TEXT PRIMARY KEY,
      method TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS worker_dock_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO worker_dock_meta(id, revision) VALUES(1, 0);

    CREATE TABLE IF NOT EXISTS worker_dock_facts (
      dispatch_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      worktree_id TEXT NOT NULL,
      assignee_handle TEXT NOT NULL,
      assignee_orca_session_id TEXT NOT NULL,
      status TEXT NOT NULL,
      outcome TEXT NOT NULL,
      summary TEXT NOT NULL,
      acked INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TRIGGER IF NOT EXISTS trg_dispatch_insert_dock
    AFTER INSERT ON dispatch_contexts
    BEGIN
      INSERT OR REPLACE INTO worker_dock_facts(
        dispatch_id, run_id, task_id, slot_id, worktree_id,
        assignee_handle, assignee_orca_session_id, status, outcome, summary, acked, updated_at
      ) VALUES (
        NEW.dispatch_id, NEW.run_id, NEW.task_id, NEW.slot_id, NEW.worktree_id,
        NEW.assignee_handle, NEW.assignee_orca_session_id, NEW.status, NEW.outcome, NEW.summary, 0, NEW.updated_at
      );
      UPDATE worker_dock_meta SET revision = revision + 1 WHERE id = 1;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_dispatch_update_dock
    AFTER UPDATE ON dispatch_contexts
    BEGIN
      INSERT OR REPLACE INTO worker_dock_facts(
        dispatch_id, run_id, task_id, slot_id, worktree_id,
        assignee_handle, assignee_orca_session_id, status, outcome, summary, acked, updated_at
      ) VALUES (
        NEW.dispatch_id, NEW.run_id, NEW.task_id, NEW.slot_id, NEW.worktree_id,
        NEW.assignee_handle, NEW.assignee_orca_session_id, NEW.status, NEW.outcome, NEW.summary,
        COALESCE((SELECT acked FROM worker_dock_facts WHERE dispatch_id = NEW.dispatch_id), 0),
        NEW.updated_at
      );
      UPDATE worker_dock_meta SET revision = revision + 1 WHERE id = 1;
    END;
  )SQL");
}

DispatchContext OrchestrationDb::row_to_dispatch(storage::Stmt& st) {
  DispatchContext d;
  d.dispatch_id = st.col_text(0);
  d.run_id = st.col_text(1);
  d.task_id = st.col_text(2);
  d.depth = static_cast<int>(st.col_int64(3));
  d.coordinator_address = st.col_text(4);
  d.assignee_orca_session_id = st.col_text(5);
  d.assignee_handle = st.col_text(6);
  d.assignee_pane_key = st.col_text(7);
  d.process_incarnation = st.col_text(8);
  d.slot_id = st.col_text(9);
  d.worktree_id = st.col_text(10);
  d.status = st.col_text(11);
  d.outcome = st.col_text(12);
  d.summary = st.col_text(13);
  d.created_at = st.col_int64(14);
  d.updated_at = st.col_int64(15);
  return d;
}

json OrchestrationDb::create_run(const json& params) {
  std::string run_id = params.value("runId", "run_" + generate_uuid_v4().substr(0, 8));
  std::string title = params.value("title", "");
  std::string repo_path = params.value("repoPath", "");
  std::string coord = params.value("coordinatorAddress", "");
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT OR REPLACE INTO runs(run_id,title,repo_path,coordinator_address,status,created_at,updated_at) "
                   "VALUES(?1,?2,?3,?4,'active',?5,?5);");
  st.bind_text(1, run_id);
  st.bind_text(2, title);
  st.bind_text(3, repo_path);
  st.bind_text(4, coord);
  st.bind_int64(5, now);
  st.step();
  return json{{"runId", run_id}, {"title", title}, {"repoPath", repo_path}, {"coordinatorAddress", coord}, {"status", "active"}, {"createdAt", now}};
}

json OrchestrationDb::list_runs() {
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT run_id,title,repo_path,coordinator_address,status,created_at,updated_at FROM runs ORDER BY updated_at DESC;");
  while (st && st.step() == SQLITE_ROW) {
    out.push_back(json{
        {"runId", st.col_text(0)},
        {"title", st.col_text(1)},
        {"repoPath", st.col_text(2)},
        {"coordinatorAddress", st.col_text(3)},
        {"status", st.col_text(4)},
        {"createdAt", st.col_int64(5)},
        {"updatedAt", st.col_int64(6)},
    });
  }
  return out;
}

std::optional<json> OrchestrationDb::get_run(const std::string& run_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT run_id,title,repo_path,coordinator_address,status,created_at,updated_at FROM runs WHERE run_id=?1;");
  st.bind_text(1, run_id);
  if (st && st.step() == SQLITE_ROW) {
    return json{
        {"runId", st.col_text(0)},
        {"title", st.col_text(1)},
        {"repoPath", st.col_text(2)},
        {"coordinatorAddress", st.col_text(3)},
        {"status", st.col_text(4)},
        {"createdAt", st.col_int64(5)},
        {"updatedAt", st.col_int64(6)},
    };
  }
  return std::nullopt;
}

json OrchestrationDb::create_task(const json& params) {
  std::string task_id = params.value("taskId", "task_" + generate_uuid_v4().substr(0, 8));
  std::string run_id = params.value("runId", "");
  std::string title = params.value("title", "");
  std::string body = params.value("body", "");
  json deps = params.value("dependsOn", json::array());
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT OR REPLACE INTO tasks(task_id,run_id,title,body,status,depends_on_json,created_at,updated_at) "
                   "VALUES(?1,?2,?3,?4,'pending',?5,?6,?6);");
  st.bind_text(1, task_id);
  st.bind_text(2, run_id);
  st.bind_text(3, title);
  st.bind_text(4, body);
  st.bind_text(5, deps.dump());
  st.bind_int64(6, now);
  st.step();
  return json{{"taskId", task_id}, {"runId", run_id}, {"title", title}, {"body", body}, {"status", "pending"}, {"dependsOn", deps}};
}

json OrchestrationDb::update_task(const json& params) {
  std::string task_id = params.value("taskId", "");
  std::string status = params.value("status", "in_progress");
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE tasks SET status=?2, updated_at=?3 WHERE task_id=?1;");
  st.bind_text(1, task_id);
  st.bind_text(2, status);
  st.bind_int64(3, now);
  st.step();
  return json{{"taskId", task_id}, {"status", status}, {"updatedAt", now}};
}

json OrchestrationDb::list_tasks(const std::string& run_id) {
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  const char* sql = run_id.empty()
                        ? "SELECT task_id,run_id,title,body,status,depends_on_json,created_at,updated_at FROM tasks ORDER BY created_at DESC;"
                        : "SELECT task_id,run_id,title,body,status,depends_on_json,created_at,updated_at FROM tasks WHERE run_id=?1 ORDER BY created_at ASC;";
  storage::Stmt st(db_.raw(), sql);
  if (!run_id.empty()) st.bind_text(1, run_id);
  while (st && st.step() == SQLITE_ROW) {
    json deps = json::parse(st.col_text(5), nullptr, false);
    if (!deps.is_array()) deps = json::array();
    out.push_back(json{
        {"taskId", st.col_text(0)},
        {"runId", st.col_text(1)},
        {"title", st.col_text(2)},
        {"body", st.col_text(3)},
        {"status", st.col_text(4)},
        {"dependsOn", deps},
        {"createdAt", st.col_int64(6)},
        {"updatedAt", st.col_int64(7)},
    });
  }
  return out;
}

bool OrchestrationDb::insert_dispatch(const DispatchContext& ctx) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT OR IGNORE INTO dispatch_contexts("
                   "dispatch_id,run_id,task_id,depth,coordinator_address,"
                   "assignee_orca_session_id,assignee_handle,assignee_pane_key,process_incarnation,"
                   "slot_id,worktree_id,status,outcome,summary,created_at,updated_at) "
                   "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16);");
  int64_t now = now_epoch_ms();
  st.bind_text(1, ctx.dispatch_id);
  st.bind_text(2, ctx.run_id);
  st.bind_text(3, ctx.task_id);
  st.bind_int64(4, ctx.depth);
  st.bind_text(5, ctx.coordinator_address);
  st.bind_text(6, ctx.assignee_orca_session_id);
  st.bind_text(7, ctx.assignee_handle);
  st.bind_text(8, ctx.assignee_pane_key);
  st.bind_text(9, ctx.process_incarnation);
  st.bind_text(10, ctx.slot_id);
  st.bind_text(11, ctx.worktree_id);
  st.bind_text(12, ctx.status.empty() ? "pending" : ctx.status);
  st.bind_text(13, ctx.outcome);
  st.bind_text(14, ctx.summary);
  st.bind_int64(15, ctx.created_at ? ctx.created_at : now);
  st.bind_int64(16, ctx.updated_at ? ctx.updated_at : now);
  if (!ctx.is_chat_worker()) return st.step() == SQLITE_DONE && sqlite3_changes(db_.raw()) == 1;
  if (!db_.exec("BEGIN IMMEDIATE")) return false;
  storage::Stmt claim(db_.raw(),
      "UPDATE tasks SET status='in_progress',updated_at=?3 WHERE task_id=?1 AND run_id=?2 AND status='pending'");
  claim.bind_text(1, ctx.task_id);
  claim.bind_text(2, ctx.run_id);
  claim.bind_int64(3, now);
  if (claim.step() == SQLITE_DONE && sqlite3_changes(db_.raw()) == 1 &&
      st.step() == SQLITE_DONE && sqlite3_changes(db_.raw()) == 1 && db_.exec("COMMIT")) return true;
  db_.exec("ROLLBACK");
  return false;
}

bool OrchestrationDb::update_dispatch_status(const std::string& dispatch_id,
                                             const std::string& status,
                                             const std::string& outcome,
                                             const std::string& summary) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "UPDATE dispatch_contexts SET status=?2, outcome=?3, summary=?4, updated_at=?5 WHERE dispatch_id=?1;");
  st.bind_text(1, dispatch_id);
  st.bind_text(2, status);
  st.bind_text(3, outcome);
  st.bind_text(4, summary);
  st.bind_int64(5, now_epoch_ms());
  return st.step() == SQLITE_DONE;
}

std::optional<DispatchContext> OrchestrationDb::find_dispatch(const std::string& dispatch_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT dispatch_id,run_id,task_id,depth,coordinator_address,"
                   "assignee_orca_session_id,assignee_handle,assignee_pane_key,process_incarnation,"
                   "slot_id,worktree_id,status,outcome,summary,created_at,updated_at "
                   "FROM dispatch_contexts WHERE dispatch_id=?1;");
  st.bind_text(1, dispatch_id);
  if (st && st.step() == SQLITE_ROW) return row_to_dispatch(st);
  return std::nullopt;
}

std::optional<DispatchContext> OrchestrationDb::find_l2_dispatch_for_caller(const CallerIdentity& caller) {
  if (caller.kind == "desktop" || caller.kind == "mobile") return std::nullopt;
  std::lock_guard<std::mutex> lk(db_.mutex());

  auto query_by = [&](const char* col_sql, const std::string& val, bool check_incarnation)
      -> std::optional<DispatchContext> {
    if (val.empty()) return std::nullopt;
    storage::Stmt st(db_.raw(), col_sql);
    st.bind_text(1, val);
    while (st && st.step() == SQLITE_ROW) {
      DispatchContext d = row_to_dispatch(st);
      // Exclude self-dispatch (where coordinator IS the assignee).
      if (!d.coordinator_address.empty()) {
        if ((!d.assignee_orca_session_id.empty() &&
             (d.coordinator_address == "sunshine_session_id:" + d.assignee_orca_session_id ||
              d.coordinator_address == "orca_session_id:" + d.assignee_orca_session_id)) ||
            (!d.assignee_handle.empty() && d.coordinator_address == d.assignee_handle)) {
          continue;
        }
      }
      // Guard recycled pane/handle with process_incarnation when both are present.
      if (check_incarnation && !d.process_incarnation.empty() &&
          !caller.process_incarnation.empty() &&
          d.process_incarnation != caller.process_incarnation) {
        continue;
      }
      return d;
    }
    return std::nullopt;
  };

  // Resolution order: assignee_orca_session_id -> assignee_handle -> assignee_pane_key.
  // Matches active (pending, dispatched) AND settled (completed, failed, circuit_broken) rows.
  constexpr const char* kSelectBase =
      "SELECT dispatch_id,run_id,task_id,depth,coordinator_address,"
      "assignee_orca_session_id,assignee_handle,assignee_pane_key,process_incarnation,"
      "slot_id,worktree_id,status,outcome,summary,created_at,updated_at "
      "FROM dispatch_contexts WHERE depth >= 1 "
      "AND status IN ('pending','dispatched','completed','failed','circuit_broken') ";

  std::string q1 = std::string(kSelectBase) + "AND assignee_orca_session_id=?1 ORDER BY updated_at DESC;";
  if (auto d = query_by(q1.c_str(), caller.orca_session_id, false)) return d;

  std::string q2 = std::string(kSelectBase) + "AND assignee_handle=?1 ORDER BY updated_at DESC;";
  if (auto d = query_by(q2.c_str(), caller.handle, true)) return d;

  std::string q3 = std::string(kSelectBase) + "AND assignee_pane_key=?1 ORDER BY updated_at DESC;";
  if (auto d = query_by(q3.c_str(), caller.pane_key, true)) return d;

  return std::nullopt;
}

std::vector<DispatchContext> OrchestrationDb::list_dispatches(const std::string& run_id) {
  std::vector<DispatchContext> out;
  std::lock_guard<std::mutex> lk(db_.mutex());
  const char* sql = run_id.empty()
                        ? "SELECT dispatch_id,run_id,task_id,depth,coordinator_address,"
                          "assignee_orca_session_id,assignee_handle,assignee_pane_key,process_incarnation,"
                          "slot_id,worktree_id,status,outcome,summary,created_at,updated_at "
                          "FROM dispatch_contexts ORDER BY updated_at DESC;"
                        : "SELECT dispatch_id,run_id,task_id,depth,coordinator_address,"
                          "assignee_orca_session_id,assignee_handle,assignee_pane_key,process_incarnation,"
                          "slot_id,worktree_id,status,outcome,summary,created_at,updated_at "
                          "FROM dispatch_contexts WHERE run_id=?1 ORDER BY updated_at DESC;";
  storage::Stmt st(db_.raw(), sql);
  if (!run_id.empty()) st.bind_text(1, run_id);
  while (st && st.step() == SQLITE_ROW) out.push_back(row_to_dispatch(st));
  return out;
}

json OrchestrationDb::record_message(const std::string& id,
                                     const std::string& run_id,
                                     const std::string& from_addr,
                                     const std::string& to_addr,
                                     const std::string& type,
                                     const std::string& subject,
                                     const std::string& body,
                                     const std::string& reply_to,
                                     const std::string& dispatch_id) {
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  {
    storage::Stmt st(db_.raw(),
                     "INSERT INTO messages(id,run_id,from_addr,to_addr,type,subject,body,reply_to,dispatch_id,created_at) "
                     "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10);");
    st.bind_text(1, id);
    st.bind_text(2, run_id);
    st.bind_text(3, from_addr);
    st.bind_text(4, to_addr);
    st.bind_text(5, type);
    st.bind_text(6, subject);
    st.bind_text(7, body);
    st.bind_text(8, reply_to);
    st.bind_text(9, dispatch_id);
    st.bind_int64(10, now);
    st.step();
  }
  {
    storage::Stmt d(db_.raw(), "INSERT OR IGNORE INTO deliveries(message_id,recipient,acked,delivered_at) VALUES(?1,?2,0,?3);");
    d.bind_text(1, id);
    d.bind_text(2, to_addr);
    d.bind_int64(3, now);
    d.step();
  }
  return json{
      {"messageId", id},
      {"runId", run_id},
      {"from", from_addr},
      {"to", to_addr},
      {"type", type},
      {"subject", subject},
      {"body", body},
      {"replyTo", reply_to},
      {"dispatchId", dispatch_id},
      {"createdAt", now},
  };
}

std::optional<json> OrchestrationDb::message_header(const std::string& id) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT from_addr,to_addr,subject,run_id FROM messages WHERE id=?1");
  st.bind_text(1, id);
  if (!st || st.step() != SQLITE_ROW) return std::nullopt;
  return json{{"from", st.col_text(0)}, {"to", st.col_text(1)}, {"subject", st.col_text(2)}, {"runId", st.col_text(3)}};
}

json OrchestrationDb::list_inbox(const std::string& recipient, bool unread_only) {
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  std::string sql =
      "SELECT m.id,m.run_id,m.from_addr,m.to_addr,m.type,m.subject,m.body,m.reply_to,m.dispatch_id,m.created_at,d.acked "
      "FROM messages m JOIN deliveries d ON d.message_id = m.id "
      "WHERE d.recipient=?1 ";
  if (unread_only) sql += "AND d.acked=0 ";
  sql += "ORDER BY m.created_at ASC;";
  storage::Stmt st(db_.raw(), sql.c_str());
  st.bind_text(1, recipient);
  while (st && st.step() == SQLITE_ROW) {
    out.push_back(json{
        {"messageId", st.col_text(0)},
        {"runId", st.col_text(1)},
        {"from", st.col_text(2)},
        {"to", st.col_text(3)},
        {"type", st.col_text(4)},
        {"subject", st.col_text(5)},
        {"body", st.col_text(6)},
        {"replyTo", st.col_text(7)},
        {"dispatchId", st.col_text(8)},
        {"createdAt", st.col_int64(9)},
        {"acked", st.col_int64(10) != 0},
    });
  }
  return out;
}

bool OrchestrationDb::acknowledge_message(const std::string& message_id, const std::string& recipient) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE deliveries SET acked=1 WHERE message_id=?1 AND recipient=?2;");
  st.bind_text(1, message_id);
  st.bind_text(2, recipient);
  return st.step() == SQLITE_DONE;
}

json OrchestrationDb::create_gate(const std::string& id,
                                  const std::string& run_id,
                                  const std::string& question,
                                  const std::string& from_addr,
                                  const std::string& to_addr) {
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT INTO decision_gates(id,run_id,question,from_addr,to_addr,status,created_at) "
                   "VALUES(?1,?2,?3,?4,?5,'pending',?6);");
  st.bind_text(1, id);
  st.bind_text(2, run_id);
  st.bind_text(3, question);
  st.bind_text(4, from_addr);
  st.bind_text(5, to_addr);
  st.bind_int64(6, now);
  st.step();
  return json{{"gateId", id}, {"runId", run_id}, {"question", question}, {"status", "pending"}, {"createdAt", now}};
}

json OrchestrationDb::answer_gate(const std::string& gate_id, const std::string& answer) {
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE decision_gates SET answer=?2, status='answered', answered_at=?3 WHERE id=?1;");
  st.bind_text(1, gate_id);
  st.bind_text(2, answer);
  st.bind_int64(3, now);
  st.step();
  return json{{"gateId", gate_id}, {"answer", answer}, {"status", "answered"}, {"answeredAt", now}};
}

json OrchestrationDb::list_gates(const std::string& run_id) {
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  const char* sql = run_id.empty()
                        ? "SELECT id,run_id,question,from_addr,to_addr,answer,status,created_at,answered_at FROM decision_gates ORDER BY created_at DESC;"
                        : "SELECT id,run_id,question,from_addr,to_addr,answer,status,created_at,answered_at FROM decision_gates WHERE run_id=?1 ORDER BY created_at DESC;";
  storage::Stmt st(db_.raw(), sql);
  if (!run_id.empty()) st.bind_text(1, run_id);
  while (st && st.step() == SQLITE_ROW) {
    out.push_back(json{
        {"gateId", st.col_text(0)},
        {"runId", st.col_text(1)},
        {"question", st.col_text(2)},
        {"from", st.col_text(3)},
        {"to", st.col_text(4)},
        {"answer", st.col_is_null(5) ? json(nullptr) : json(st.col_text(5))},
        {"status", st.col_text(6)},
        {"createdAt", st.col_int64(7)},
        {"answeredAt", st.col_is_null(8) ? json(nullptr) : json(st.col_int64(8))},
    });
  }
  return out;
}

std::optional<json> OrchestrationDb::get_receipt(const std::string& request_id) {
  if (request_id.empty()) return std::nullopt;
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT response_json FROM mutation_receipts WHERE request_id=?1;");
  st.bind_text(1, request_id);
  if (st && st.step() == SQLITE_ROW) {
    json parsed = json::parse(st.col_text(0), nullptr, false);
    if (!parsed.is_discarded()) return parsed;
  }
  return std::nullopt;
}

void OrchestrationDb::save_receipt(const std::string& request_id, const std::string& method, const json& response) {
  if (request_id.empty()) return;
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT OR REPLACE INTO mutation_receipts(request_id,method,response_json,created_at) "
                   "VALUES(?1,?2,?3,?4);");
  st.bind_text(1, request_id);
  st.bind_text(2, method);
  st.bind_text(3, response.dump());
  st.bind_int64(4, now_epoch_ms());
  st.step();
}

int64_t OrchestrationDb::worker_dock_revision() {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT revision FROM worker_dock_meta WHERE id=1;");
  if (st && st.step() == SQLITE_ROW) return st.col_int64(0);
  return 0;
}

json OrchestrationDb::read_worker_dock(int64_t) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  int64_t rev = 0;
  {
    storage::Stmt r(db_.raw(), "SELECT revision FROM worker_dock_meta WHERE id=1;");
    if (r && r.step() == SQLITE_ROW) rev = r.col_int64(0);
  }
  json workers = json::array();
  storage::Stmt st(db_.raw(),
                   "SELECT dispatch_id,run_id,task_id,slot_id,worktree_id,assignee_handle,"
                   "assignee_orca_session_id,status,outcome,summary,acked,updated_at,"
                   "(SELECT coordinator_address FROM dispatch_contexts d WHERE d.dispatch_id=f.dispatch_id),"
                   "(SELECT created_at FROM dispatch_contexts d WHERE d.dispatch_id=f.dispatch_id) "
                   "FROM worker_dock_facts f ORDER BY updated_at DESC;");
  while (st && st.step() == SQLITE_ROW) {
    workers.push_back(json{
        {"dispatchId", st.col_text(0)},
        {"runId", st.col_text(1)},
        {"taskId", st.col_text(2)},
        {"slotId", st.col_text(3)},
        {"worktreeId", st.col_text(4)},
        {"handle", st.col_text(5)},
        {"sessionId", st.col_text(6)},
        {"status", st.col_text(7)},
        {"outcome", st.col_text(8)},
        {"summary", st.col_text(9)},
        {"acked", st.col_int64(10) != 0},
        {"updatedAt", st.col_int64(11)},
        {"coordinatorAddress", st.col_text(12)},
        {"createdAt", st.col_int64(13)},
    });
  }
  return json{{"revision", rev}, {"workers", workers}};
}

bool OrchestrationDb::acknowledge_worker_dock(const std::map<std::string, int64_t>& settlements,
                                              bool acknowledged) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  if (settlements.empty() || !db_.exec("BEGIN IMMEDIATE")) return false;
  storage::Stmt st(db_.raw(), "UPDATE worker_dock_facts SET acked=?1 WHERE dispatch_id=?2 AND updated_at=?3 "
                              "AND status IN ('failed','circuit_broken')");
  for (const auto& [id, at] : settlements) {
    st.reset();
    st.bind_int64(1, acknowledged ? 1 : 0);
    st.bind_text(2, id);
    st.bind_int64(3, at);
    if (st.step() != SQLITE_DONE || sqlite3_changes(db_.raw()) != 1) {
      db_.exec("ROLLBACK");
      return false;
    }
  }
  if (db_.exec("UPDATE worker_dock_meta SET revision=revision+1 WHERE id=1") && db_.exec("COMMIT")) return true;
  db_.exec("ROLLBACK");
  return false;
}

}  // namespace sunshine::orchestration
