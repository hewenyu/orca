#include "agents/journal_engine.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

#include <algorithm>
#include <chrono>
#include <stdexcept>

namespace sunshine::agents {

bool DeltaAppendCache::append(const std::string& item_key,
                              std::string_view delta,
                              uint64_t expected_base_len,
                              std::string& full_out) {
  auto it = map_.find(item_key);
  if (it == map_.end() || it->second.size() != expected_base_len) {
    // Mismatch drops textAppend and asks subscriber to resubscribe.
    return false;
  }
  it->second.append(delta);
  full_out = it->second;
  lru_.remove(item_key);
  lru_.push_front(item_key);
  return true;
}

void DeltaAppendCache::seed(const std::string& item_key, const std::string& text) {
  auto it = map_.find(item_key);
  if (it != map_.end()) {
    it->second = text;
    lru_.remove(item_key);
    lru_.push_front(item_key);
    return;
  }
  while (map_.size() >= capacity_ && !lru_.empty()) {
    map_.erase(lru_.back());
    lru_.pop_back();
  }
  map_[item_key] = text;
  lru_.push_front(item_key);
}

void DeltaAppendCache::clear() {
  map_.clear();
  lru_.clear();
}

void DeltaAppendCache::evict_turn_items(const std::vector<std::string>& keys) {
  for (const auto& k : keys) {
    if (map_.erase(k)) lru_.remove(k);
  }
}

JournalEngine::JournalEngine(std::string profile_dir)
    : profile_dir_(std::move(profile_dir)),
      db_path_(fs::join_path(profile_dir_, "agent-journals.db")) {}

bool JournalEngine::open() {
  if (!fs::ensure_dir(profile_dir_, 0700)) return false;
  if (!db_.open(db_path_, false)) return false;
  if (!ensure_schema()) return false;
  generation_ = now_epoch_ms();
  for (const auto& session : list_sessions()) {
    if (!list_queued_messages(session.session_id).empty()) pause_reasons_[session.session_id] = "restarted";
    if (session.state == "working" || session.state == "waiting_input" ||
        session.state == "compacting" || session.state == "stopping") {
      finish_turn(session.session_id, "interruption", "The agent disconnected when the daemon restarted.");
    }
  }
  return true;
}

bool JournalEngine::ensure_schema() {
  std::lock_guard<std::mutex> lk(db_.mutex());
  if (!db_.exec(R"SQL(
    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      worktree_id TEXT NOT NULL DEFAULT '',
      cwd TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'idle',
      mode TEXT NOT NULL DEFAULT 'ask',
      model TEXT NOT NULL DEFAULT '',
      effort TEXT NOT NULL DEFAULT '',
      resume_cursor_json TEXT NOT NULL DEFAULT '{}',
      epoch INTEGER NOT NULL DEFAULT 1,
      next_seq INTEGER NOT NULL DEFAULT 1,
      live_text_shown INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS journal_items (
      session_id TEXT NOT NULL,
      epoch INTEGER NOT NULL DEFAULT 1,
      sequence INTEGER NOT NULL,
      sequence_index INTEGER NOT NULL DEFAULT 0,
      item_id TEXT NOT NULL,
      body_json TEXT NOT NULL,
      observed_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, epoch, sequence, sequence_index)
    );
    CREATE INDEX IF NOT EXISTS idx_journal_item_id ON journal_items(session_id, item_id);
    CREATE INDEX IF NOT EXISTS idx_journal_pending_prompts ON journal_items(session_id,epoch,sequence)
      WHERE json_extract(body_json,'$.kind') IN ('question','approval')
        AND json_extract(body_json,'$.resolution.state')='pending';
    CREATE INDEX IF NOT EXISTS idx_journal_clears ON journal_items(session_id,epoch,sequence)
      WHERE json_extract(body_json,'$.contextClear') IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_journal_running_tools ON journal_items(session_id,epoch,sequence)
      WHERE json_extract(body_json,'$.kind')='tool-call' AND json_extract(body_json,'$.state')='running';
    CREATE TABLE IF NOT EXISTS envelopes (
      client_operation_id TEXT PRIMARY KEY,
      fingerprint TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS queued_messages (
      session_id TEXT NOT NULL,
      msg_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      body_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, msg_id)
    );
    CREATE TABLE IF NOT EXISTS agent_requests (
      session_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      request_epoch INTEGER NOT NULL DEFAULT 1,
      turn_item_id TEXT NOT NULL,
      state TEXT NOT NULL,
      outcome TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      submission_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (session_id, request_id)
    );
    INSERT OR IGNORE INTO agent_requests(session_id,request_id,turn_item_id,state)
      SELECT session_id,msg_id,'','queued' FROM queued_messages;
    CREATE TRIGGER IF NOT EXISTS record_queued_request AFTER INSERT ON queued_messages BEGIN
      INSERT INTO agent_requests(session_id,request_id,turn_item_id,state)
        VALUES(NEW.session_id,NEW.msg_id,'','queued');
    END;
    CREATE TRIGGER IF NOT EXISTS cancel_queued_request AFTER DELETE ON queued_messages BEGIN
      UPDATE agent_requests SET state='done',outcome='cancellation'
        WHERE session_id=OLD.session_id AND request_id=OLD.msg_id AND state='queued';
    END;
    CREATE TRIGGER IF NOT EXISTS dequeue_dispatched_request AFTER UPDATE OF state ON agent_requests
    WHEN OLD.state='queued' AND NEW.state='working' BEGIN
      DELETE FROM queued_messages WHERE session_id=NEW.session_id AND msg_id=NEW.request_id;
    END;
    CREATE INDEX IF NOT EXISTS idx_agent_requests_id ON agent_requests(request_id);
    CREATE INDEX IF NOT EXISTS idx_agent_requests_turn ON agent_requests(session_id,turn_item_id);
    CREATE INDEX IF NOT EXISTS idx_agent_requests_working ON agent_requests(session_id) WHERE state='working';
  )SQL")) return false;
  auto add_column = [&](const char* table, const char* column, const char* spec) {
    if (sqlite3_table_column_metadata(db_.raw(), nullptr, table, column, nullptr, nullptr,
                                      nullptr, nullptr, nullptr) == SQLITE_OK) return true;
    auto sql = std::string("ALTER TABLE ") + table + " ADD COLUMN " + column + " " + spec;
    return db_.exec(sql.c_str());
  };
  return add_column("sessions", "tab_id", "TEXT NOT NULL DEFAULT ''") &&
         add_column("sessions", "system_prompt", "TEXT NOT NULL DEFAULT ''") &&
         add_column("journal_items", "revision", "INTEGER NOT NULL DEFAULT 1") &&
         add_column("journal_items", "changed_seq", "INTEGER NOT NULL DEFAULT 0") &&
         add_column("journal_items", "turn_item_id", "TEXT NOT NULL DEFAULT ''") &&
         add_column("journal_items", "provider_checkpoint", "TEXT") &&
         add_column("agent_requests", "request_epoch", "INTEGER NOT NULL DEFAULT 1") &&
         add_column("sessions", "planning", "INTEGER NOT NULL DEFAULT 0") &&
         db_.exec(R"SQL(
           CREATE TRIGGER IF NOT EXISTS stamp_agent_request AFTER INSERT ON agent_requests BEGIN
             UPDATE agent_requests SET request_epoch=(SELECT epoch FROM sessions WHERE session_id=NEW.session_id)
               WHERE session_id=NEW.session_id AND request_id=NEW.request_id;
           END;
           UPDATE sessions SET mode='ask',planning=1 WHERE mode='plan' AND provider IN ('codex','claude');
           CREATE TABLE IF NOT EXISTS chat_sources(
             provider TEXT NOT NULL, source TEXT NOT NULL, PRIMARY KEY(provider,source)
           ) WITHOUT ROWID;
           CREATE VIEW IF NOT EXISTS active_chat_sources AS
             SELECT session_id, provider,
               COALESCE(NULLIF(json_extract(resume_cursor_json,'$.transcriptPath'),''),
                        json_extract(resume_cursor_json,CASE provider
                          WHEN 'codex' THEN '$.threadId' WHEN 'claude' THEN '$.claudeSessionId'
                          ELSE '$.sessionId' END)) AS source
             FROM sessions WHERE worktree_id<>'' AND json_valid(resume_cursor_json);
           INSERT OR IGNORE INTO chat_sources SELECT provider,source FROM active_chat_sources WHERE source<>'';
           CREATE TRIGGER IF NOT EXISTS remember_chat_source AFTER UPDATE OF resume_cursor_json ON sessions BEGIN
             INSERT OR IGNORE INTO chat_sources SELECT provider,source FROM active_chat_sources
             WHERE session_id=NEW.session_id AND source<>'';
           END;
           PRAGMA user_version = 9;
         )SQL");
}

// Pitfall #3: exact canonical SHA-256 request replay fingerprints.
std::string JournalEngine::compute_envelope_fingerprint(const std::string& method, const json& params) {
  std::string canon_method = method;
  if (method == "agentSession.respondToApproval") {
    canon_method = "agentSession.respondTo:approval";
  } else if (method == "agentSession.respondToQuestion") {
    canon_method = "agentSession.respondTo:question";
  }
  json norm = params.is_object() ? params : json::object();
  if (norm.contains("envelope")) {
    auto envelope = norm.at("envelope");
    norm.erase("envelope");
    if (method == "agentSession.create") norm.erase("tabPlacement");
    if (method == "agentSession.send" && norm.contains("body") && norm["body"].is_object()) {
      for (const char* key : {"from", "typedBy", "quoted", "origin", "asker", "connectorConversation",
                              "leaveEligible", "connectorDelivery", "connectorClaim", "carriedCards",
                              "carriedAskers", "memorySource", "triggeredBy", "automationRun", "itemOwner"}) {
        norm["body"].erase(key);
      }
    }
    return canonical_sha256(json{{"method", canon_method}, {"sessionId", envelope.at("sessionId")},
                                 {"fields", norm}});
  }
  if (method == "agentSession.create") {
    norm.erase("tabPlacement");
    if (!norm.contains("expectedRuntimeFence")) norm["expectedRuntimeFence"] = nullptr;
    // Intentionally keep tabId if supplied.
  }
  if (method == "agentSession.send" || method == "agentSession.sendRecorded") {
    for (const char* strip : {"from", "typedBy", "quoted", "origin"}) {
      norm.erase(strip);
    }
    if (norm.contains("text") && norm["text"].is_string()) {
      norm["text"] = trim_end(norm["text"].get<std::string>());
    }
    if (norm.contains("body") && norm["body"].is_string()) {
      norm["body"] = trim_end(norm["body"].get<std::string>());
    }
  }
  return canonical_sha256(json{{"method", canon_method}, {"params", norm}});
}

std::optional<json> JournalEngine::lookup_envelope(const std::string& client_op_id,
                                                   const std::string& fingerprint) {
  if (client_op_id.empty()) return std::nullopt;
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT fingerprint, response_json FROM envelopes WHERE client_operation_id=?1;");
  st.bind_text(1, client_op_id);
  if (st && st.step() == SQLITE_ROW) {
    if (st.col_text(0) != fingerprint) {
      return json{{"error", {{"code", "idempotency_conflict"},
                             {"message", "clientOperationId reused with different request payload"}}}};
    }
    json parsed = json::parse(st.col_text(1), nullptr, false);
    if (!parsed.is_discarded()) return parsed;
  }
  return std::nullopt;
}

void JournalEngine::save_envelope(const std::string& client_op_id,
                                  const std::string& fingerprint,
                                  const json& response) {
  if (client_op_id.empty()) return;
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT OR REPLACE INTO envelopes(client_operation_id,fingerprint,response_json,created_at) "
                   "VALUES(?1,?2,?3,?4);");
  st.bind_text(1, client_op_id);
  st.bind_text(2, fingerprint);
  st.bind_text(3, response.dump());
  st.bind_int64(4, now_epoch_ms());
  st.step();
}

bool JournalEngine::upsert_session(const SessionMeta& meta) {
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "INSERT INTO sessions(session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                   "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at,tab_id,system_prompt,planning) "
                   "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18) "
                   "ON CONFLICT(session_id) DO UPDATE SET provider=excluded.provider,worktree_id=excluded.worktree_id,"
                   "cwd=excluded.cwd,title=excluded.title,state=excluded.state,mode=excluded.mode,model=excluded.model,"
                   "effort=excluded.effort,resume_cursor_json=excluded.resume_cursor_json,epoch=excluded.epoch,"
                   "next_seq=excluded.next_seq,live_text_shown=excluded.live_text_shown,updated_at=excluded.updated_at,tab_id=excluded.tab_id,system_prompt=excluded.system_prompt,planning=excluded.planning;");
  st.bind_text(1, meta.session_id);
  st.bind_text(2, meta.provider);
  st.bind_text(3, meta.worktree_id);
  st.bind_text(4, meta.cwd);
  st.bind_text(5, meta.title);
  st.bind_text(6, meta.state);
  st.bind_text(7, meta.mode);
  st.bind_text(8, meta.model);
  st.bind_text(9, meta.effort);
  st.bind_text(10, meta.resume_cursor.dump());
  st.bind_int64(11, meta.epoch);
  st.bind_int64(12, meta.next_seq);
  st.bind_int64(13, meta.live_text_shown ? 1 : 0);
  st.bind_int64(14, meta.created_at ? meta.created_at : now);
  st.bind_int64(15, meta.updated_at ? meta.updated_at : now);
  st.bind_text(16, meta.tab_id);
  st.bind_text(17, meta.system_prompt);
  st.bind_int64(18, meta.planning ? 1 : 0);
  return st.step() == SQLITE_DONE;
}

std::optional<SessionMeta> JournalEngine::get_session(const std::string& session_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                   "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at,tab_id,system_prompt,planning "
                   "FROM sessions WHERE session_id=?1;");
  st.bind_text(1, session_id);
  if (st && st.step() == SQLITE_ROW) {
    SessionMeta m;
    m.session_id = st.col_text(0);
    m.provider = st.col_text(1);
    m.worktree_id = st.col_text(2);
    m.cwd = st.col_text(3);
    m.title = st.col_text(4);
    m.state = st.col_text(5);
    m.mode = st.col_text(6);
    m.model = st.col_text(7);
    m.effort = st.col_text(8);
    m.resume_cursor = json::parse(st.col_text(9), nullptr, false);
    if (m.resume_cursor.is_discarded()) m.resume_cursor = json::object();
    m.epoch = st.col_int64(10);
    m.next_seq = st.col_int64(11);
    m.live_text_shown = st.col_int64(12) != 0;
    m.created_at = st.col_int64(13);
    m.updated_at = st.col_int64(14);
    m.tab_id = st.col_text(15);
    m.system_prompt = st.col_text(16);
    m.planning = st.col_int64(17) != 0;
    return m;
  }
  return std::nullopt;
}

std::vector<SessionMeta> JournalEngine::list_sessions(const std::string& worktree_id) {
  std::vector<SessionMeta> out;
  std::lock_guard<std::mutex> lk(db_.mutex());
  const char* sql = worktree_id.empty()
                        ? "SELECT session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                          "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at,tab_id,system_prompt,planning "
                          "FROM sessions ORDER BY updated_at DESC;"
                        : "SELECT session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                          "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at,tab_id,system_prompt,planning "
                          "FROM sessions WHERE worktree_id=?1 ORDER BY updated_at DESC;";
  storage::Stmt st(db_.raw(), sql);
  if (!worktree_id.empty()) st.bind_text(1, worktree_id);
  while (st && st.step() == SQLITE_ROW) {
    SessionMeta m;
    m.session_id = st.col_text(0);
    m.provider = st.col_text(1);
    m.worktree_id = st.col_text(2);
    m.cwd = st.col_text(3);
    m.title = st.col_text(4);
    m.state = st.col_text(5);
    m.mode = st.col_text(6);
    m.model = st.col_text(7);
    m.effort = st.col_text(8);
    m.resume_cursor = json::parse(st.col_text(9), nullptr, false);
    if (m.resume_cursor.is_discarded()) m.resume_cursor = json::object();
    m.epoch = st.col_int64(10);
    m.next_seq = st.col_int64(11);
    m.live_text_shown = st.col_int64(12) != 0;
    m.created_at = st.col_int64(13);
    m.updated_at = st.col_int64(14);
    m.tab_id = st.col_text(15);
    m.system_prompt = st.col_text(16);
    m.planning = st.col_int64(17) != 0;
    out.push_back(std::move(m));
  }
  return out;
}

bool JournalEngine::delete_session(const std::string& session_id) {
  std::lock_guard events(events_mu_);
  {
    std::lock_guard lock(db_.mutex());
    if (!db_.exec("BEGIN IMMEDIATE")) return false;
    for (const char* sql : {
             "DELETE FROM journal_items WHERE session_id=?1;",
             "DELETE FROM queued_messages WHERE session_id=?1;",
             "DELETE FROM agent_requests WHERE session_id=?1;",
             "DELETE FROM sessions WHERE session_id=?1;",
         }) {
      storage::Stmt st(db_.raw(), sql);
      st.bind_text(1, session_id);
      if (st.step() != SQLITE_DONE) {
        db_.exec("ROLLBACK");
        return false;
      }
    }
    if (!db_.exec("COMMIT")) {
      db_.exec("ROLLBACK");
      return false;
    }
  }
  retry_activities_.erase(session_id);
  pause_reasons_.erase(session_id);
  std::erase_if(leases_, [&](const auto& key) { return key.first.first == session_id; });
  wake_waits();
  return true;
}

bool JournalEngine::bind_legacy_tab(const std::string& sid, const std::string& tab_id) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE sessions SET tab_id=?2 WHERE session_id=?1 AND tab_id=''");
  if (!st) return false;
  st.bind_text(1, sid);
  st.bind_text(2, tab_id);
  return st.step() == SQLITE_DONE && sqlite3_changes(db_.raw()) == 1;
}

bool JournalEngine::update_session_state(const std::string& session_id, const std::string& state) {
  {
    std::lock_guard<std::mutex> lk(db_.mutex());
    storage::Stmt st(db_.raw(), "UPDATE sessions SET state=?2, updated_at=?3 WHERE session_id=?1;");
    st.bind_text(1, session_id);
    st.bind_text(2, state);
    st.bind_int64(3, now_epoch_ms());
    st.step();
  }
  publish(session_id);
  notify_status(session_id, state);
  return true;
}

bool JournalEngine::update_resume_cursor(const std::string& session_id, const json& cursor) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE sessions SET resume_cursor_json=?2, updated_at=?3 WHERE session_id=?1;");
  st.bind_text(1, session_id);
  st.bind_text(2, cursor.dump());
  st.bind_int64(3, now_epoch_ms());
  return st.step() == SQLITE_DONE;
}

bool JournalEngine::set_live_text_shown(const std::string& session_id, bool shown) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE sessions SET live_text_shown=?2 WHERE session_id=?1;");
  st.bind_text(1, session_id);
  st.bind_int64(2, shown ? 1 : 0);
  return st.step() == SQLITE_DONE;
}

bool JournalEngine::is_live_text_shown(const std::string& session_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT live_text_shown FROM sessions WHERE session_id=?1;");
  st.bind_text(1, session_id);
  if (st && st.step() == SQLITE_ROW) return st.col_int64(0) != 0;
  return true;
}

uint64_t JournalEngine::subscribe(const std::string& session_id, std::function<void(const json&)> cb) {
  std::lock_guard events(events_mu_);
  uint64_t id;
  {
    std::lock_guard lock(sub_mu_);
    id = next_sub_++;
    subs_[id] = {session_id, cb};
  }
  if (cb) cb(snapshot(session_id));
  return id;
}

void JournalEngine::unsubscribe(uint64_t sub_id) {
  std::lock_guard<std::mutex> lk(sub_mu_);
  subs_.erase(sub_id);
}

void JournalEngine::emit_live_delta(const std::string& session_id,
                                    const std::string& item_id,
                                    const std::string& delta,
                                    bool is_tool_output) {
  // Pitfall #6: Suppress live text deltas when liveTextShown is false.
  if (!is_live_text_shown(session_id)) return;
  notify_session(session_id, json{
      {"type", is_tool_output ? "toolOutputAppend" : "textAppend"},
      {"sessionId", session_id},
      {"itemId", item_id},
      {"delta", delta},
  });
}

uint64_t JournalEngine::subscribe_status(std::function<void(const json&)> cb) {
  std::lock_guard events(events_mu_);
  uint64_t id;
  {
    std::lock_guard lock(sub_mu_);
    id = next_sub_++;
    status_subs_[id] = cb;
  }
  json rows = json::array();
  for (const auto& m : list_sessions()) {
    rows.push_back({{"sessionId", m.session_id}, {"state", m.state}, {"agent", m.provider},
                    {"worktreeId", m.worktree_id}, {"tabId", m.tab_id}});
  }
  if (cb) cb({{"type", "snapshot"}, {"sessions", rows}});
  return id;
}

void JournalEngine::unsubscribe_status(uint64_t sub_id) {
  std::lock_guard<std::mutex> lk(sub_mu_);
  status_subs_.erase(sub_id);
}

void JournalEngine::notify_session(const std::string& session_id, const json& event) {
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lk(sub_mu_);
    for (const auto& [_, entry] : subs_) {
      if (entry.first.empty() || entry.first == session_id) cbs.push_back(entry.second);
    }
  }
  for (const auto& cb : cbs) {
    if (cb) cb(event);
  }
}

void JournalEngine::notify_status(const std::string& session_id, const std::string& state) {
  json ev{{"sessionId", session_id}, {"state", state}};
  std::vector<std::function<void(const json&)>> cbs;
  {
    std::lock_guard<std::mutex> lk(sub_mu_);
    for (const auto& [_, cb] : status_subs_) cbs.push_back(cb);
  }
  for (const auto& cb : cbs) {
    if (cb) cb(ev);
  }
}

}  // namespace sunshine::agents
