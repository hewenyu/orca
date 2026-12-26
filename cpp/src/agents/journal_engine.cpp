#include "agents/journal_engine.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

#include <algorithm>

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
  ensure_schema();
  return true;
}

void JournalEngine::ensure_schema() {
  std::lock_guard<std::mutex> lk(db_.mutex());
  db_.exec(R"SQL(
    PRAGMA user_version = 4;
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
                   "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at) "
                   "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15) "
                   "ON CONFLICT(session_id) DO UPDATE SET provider=excluded.provider,worktree_id=excluded.worktree_id,"
                   "cwd=excluded.cwd,title=excluded.title,state=excluded.state,mode=excluded.mode,model=excluded.model,"
                   "effort=excluded.effort,resume_cursor_json=excluded.resume_cursor_json,epoch=excluded.epoch,"
                   "next_seq=excluded.next_seq,live_text_shown=excluded.live_text_shown,updated_at=excluded.updated_at;");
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
  return st.step() == SQLITE_DONE;
}

std::optional<SessionMeta> JournalEngine::get_session(const std::string& session_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                   "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at "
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
    return m;
  }
  return std::nullopt;
}

std::vector<SessionMeta> JournalEngine::list_sessions(const std::string& worktree_id) {
  std::vector<SessionMeta> out;
  std::lock_guard<std::mutex> lk(db_.mutex());
  const char* sql = worktree_id.empty()
                        ? "SELECT session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                          "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at "
                          "FROM sessions ORDER BY updated_at DESC;"
                        : "SELECT session_id,provider,worktree_id,cwd,title,state,mode,model,effort,"
                          "resume_cursor_json,epoch,next_seq,live_text_shown,created_at,updated_at "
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
    out.push_back(std::move(m));
  }
  return out;
}

bool JournalEngine::delete_session(const std::string& session_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  for (const char* sql : {
           "DELETE FROM journal_items WHERE session_id=?1;",
           "DELETE FROM queued_messages WHERE session_id=?1;",
           "DELETE FROM sessions WHERE session_id=?1;",
       }) {
    storage::Stmt st(db_.raw(), sql);
    st.bind_text(1, session_id);
    st.step();
  }
  return true;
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

json JournalEngine::append_item(const std::string& session_id,
                                const std::string& item_id,
                                const json& body,
                                int sequence_index) {
  int64_t seq = 1;
  int64_t epoch = 1;
  int64_t now = now_epoch_ms();
  {
    std::lock_guard<std::mutex> lk(db_.mutex());
    storage::Stmt sel(db_.raw(), "SELECT epoch, next_seq FROM sessions WHERE session_id=?1;");
    sel.bind_text(1, session_id);
    if (sel && sel.step() == SQLITE_ROW) {
      epoch = sel.col_int64(0);
      seq = sel.col_int64(1);
    }
    storage::Stmt ins(db_.raw(),
                      "INSERT INTO journal_items(session_id,epoch,sequence,sequence_index,item_id,body_json,observed_at) "
                      "VALUES(?1,?2,?3,?4,?5,?6,?7);");
    ins.bind_text(1, session_id);
    ins.bind_int64(2, epoch);
    ins.bind_int64(3, seq);
    ins.bind_int64(4, sequence_index);
    ins.bind_text(5, item_id);
    ins.bind_text(6, body.dump());
    ins.bind_int64(7, now);
    ins.step();
    storage::Stmt upd(db_.raw(), "UPDATE sessions SET next_seq=?2, updated_at=?3 WHERE session_id=?1;");
    upd.bind_text(1, session_id);
    upd.bind_int64(2, seq + 1);
    upd.bind_int64(3, now);
    upd.step();
  }
  json row{
      {"itemId", item_id},
      {"sequence", seq},
      {"sequenceIndex", sequence_index},
      {"epoch", epoch},
      {"observedAt", now},
      {"body", body},
  };
  notify_session(session_id, json{{"type", "item"}, {"sessionId", session_id}, {"item", row}});
  return row;
}

json JournalEngine::get_item(const std::string& session_id, const std::string& item_id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT sequence, sequence_index, epoch, observed_at, body_json "
                   "FROM journal_items WHERE session_id=?1 AND item_id=?2 ORDER BY epoch DESC LIMIT 1;");
  st.bind_text(1, session_id);
  st.bind_text(2, item_id);
  if (st && st.step() == SQLITE_ROW) {
    json body = json::parse(st.col_text(4), nullptr, false);
    return json{
        {"itemId", item_id},
        {"sequence", st.col_int64(0)},
        {"sequenceIndex", st.col_int64(1)},
        {"epoch", st.col_int64(2)},
        {"observedAt", st.col_int64(3)},
        {"body", body},
    };
  }
  return json{{"error", {{"code", "not_found"}, {"message", "Journal item not found"}}}};
}

json JournalEngine::history(const json& params) {
  std::string sid = params.value("sessionId", "");
  int limit = std::clamp(params.value("limit", 40), 1, 500);
  std::string direction = params.value("direction", "tail");

  json items = json::array();
  int64_t epoch = 1;
  {
    std::lock_guard<std::mutex> lk(db_.mutex());
    storage::Stmt ep(db_.raw(), "SELECT epoch FROM sessions WHERE session_id=?1;");
    ep.bind_text(1, sid);
    if (ep && ep.step() == SQLITE_ROW) epoch = ep.col_int64(0);

    // Pitfall #1: ALWAYS sort by (sequence, sequence_index), never observed_at.
    const char* sql = (direction == "head")
                          ? "SELECT item_id,sequence,sequence_index,observed_at,body_json FROM journal_items "
                            "WHERE session_id=?1 AND epoch=?2 ORDER BY sequence ASC, sequence_index ASC LIMIT ?3;"
                          : "SELECT item_id,sequence,sequence_index,observed_at,body_json FROM journal_items "
                            "WHERE session_id=?1 AND epoch=?2 ORDER BY sequence DESC, sequence_index DESC LIMIT ?3;";
    storage::Stmt st(db_.raw(), sql);
    st.bind_text(1, sid);
    st.bind_int64(2, epoch);
    st.bind_int64(3, limit);
    while (st && st.step() == SQLITE_ROW) {
      json body = json::parse(st.col_text(4), nullptr, false);
      items.push_back(json{
          {"itemId", st.col_text(0)},
          {"sequence", st.col_int64(1)},
          {"sequenceIndex", st.col_int64(2)},
          {"epoch", epoch},
          {"observedAt", st.col_int64(3)},
          {"body", body},
      });
    }
  }
  if (direction != "head") std::reverse(items.begin(), items.end());
  return json{
      {"page",
       {
           {"epoch", epoch},
           {"items", items},
           {"hasMore", false},
       }},
  };
}

json JournalEngine::current_requests(const std::string& session_id) {
  json page = history(json{{"sessionId", session_id}, {"limit", 200}, {"direction", "tail"}});
  json pending = json::array();
  for (const auto& item : page["page"]["items"]) {
    const auto& body = item["body"];
    if (!body.is_object()) continue;
    std::string kind = body.value("kind", "");
    if (kind == "approval" || kind == "question") {
      if (!body.contains("resolution") || body["resolution"].value("state", "pending") == "pending") {
        pending.push_back(item);
      }
    }
  }
  return json{{"requests", pending}};
}

json JournalEngine::enqueue_message(const std::string& session_id, const json& msg) {
  std::string msg_id = msg.value("id", "q_" + generate_uuid_v4().substr(0, 8));
  int64_t now = now_epoch_ms();
  int64_t pos = 0;
  std::lock_guard<std::mutex> lk(db_.mutex());
  {
    storage::Stmt p(db_.raw(), "SELECT COALESCE(MAX(position),0)+1 FROM queued_messages WHERE session_id=?1;");
    p.bind_text(1, session_id);
    if (p && p.step() == SQLITE_ROW) pos = p.col_int64(0);
  }
  json stored = msg;
  stored["id"] = msg_id;
  storage::Stmt ins(db_.raw(),
                    "INSERT INTO queued_messages(session_id,msg_id,position,body_json,created_at) "
                    "VALUES(?1,?2,?3,?4,?5);");
  ins.bind_text(1, session_id);
  ins.bind_text(2, msg_id);
  ins.bind_int64(3, pos);
  ins.bind_text(4, stored.dump());
  ins.bind_int64(5, now);
  ins.step();
  return stored;
}

json JournalEngine::list_queued_messages(const std::string& session_id) {
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT body_json FROM queued_messages WHERE session_id=?1 ORDER BY position ASC;");
  st.bind_text(1, session_id);
  while (st && st.step() == SQLITE_ROW) {
    json b = json::parse(st.col_text(0), nullptr, false);
    if (!b.is_discarded()) out.push_back(b);
  }
  return out;
}

json JournalEngine::update_queued_message(const std::string& session_id, const std::string& id, const json& patch) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt sel(db_.raw(), "SELECT body_json FROM queued_messages WHERE session_id=?1 AND msg_id=?2;");
  sel.bind_text(1, session_id);
  sel.bind_text(2, id);
  if (!sel || sel.step() != SQLITE_ROW) return json{{"ok", false}};
  json b = json::parse(sel.col_text(0), nullptr, false);
  if (patch.is_object()) b.update(patch);
  storage::Stmt upd(db_.raw(), "UPDATE queued_messages SET body_json=?3 WHERE session_id=?1 AND msg_id=?2;");
  upd.bind_text(1, session_id);
  upd.bind_text(2, id);
  upd.bind_text(3, b.dump());
  upd.step();
  return json{{"ok", true}, {"message", b}};
}

json JournalEngine::delete_queued_message(const std::string& session_id, const std::string& id) {
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt del(db_.raw(), "DELETE FROM queued_messages WHERE session_id=?1 AND msg_id=?2;");
  del.bind_text(1, session_id);
  del.bind_text(2, id);
  del.step();
  return json{{"ok", true}};
}

json JournalEngine::move_queued_message(const std::string& session_id, const std::string& id, int to_index) {
  auto cur = list_queued_messages(session_id);
  json moved = nullptr;
  std::vector<json> items;
  for (const auto& m : cur) {
    if (m.value("id", "") == id) moved = m;
    else items.push_back(m);
  }
  if (moved.is_null()) return json{{"ok", false}};
  int idx = std::clamp(to_index, 0, static_cast<int>(items.size()));
  items.insert(items.begin() + idx, moved);
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt del(db_.raw(), "DELETE FROM queued_messages WHERE session_id=?1;");
  del.bind_text(1, session_id);
  del.step();
  int64_t now = now_epoch_ms();
  for (size_t i = 0; i < items.size(); ++i) {
    storage::Stmt ins(db_.raw(), "INSERT INTO queued_messages(session_id,msg_id,position,body_json,created_at) VALUES(?1,?2,?3,?4,?5);");
    ins.bind_text(1, session_id);
    ins.bind_text(2, items[i].value("id", ""));
    ins.bind_int64(3, static_cast<int64_t>(i + 1));
    ins.bind_text(4, items[i].dump());
    ins.bind_int64(5, now);
    ins.step();
  }
  return json{{"ok", true}, {"messages", items}};
}

json JournalEngine::hold_queued_message(const std::string& session_id, const std::string& id, int64_t lease_ms) {
  if (lease_ms <= 0) lease_ms = 10000;
  int64_t until = now_epoch_ms() + lease_ms;
  std::lock_guard<std::mutex> lk(sub_mu_);
  edit_hold_until_ms_[session_id + ":" + id] = until;
  return json{{"ok", true}, {"holdUntilMs", until}};
}

std::optional<json> JournalEngine::pop_next_queued_message(const std::string& session_id) {
  auto msgs = list_queued_messages(session_id);
  if (msgs.empty()) return std::nullopt;
  std::string first_id = msgs[0].value("id", "");
  {
    std::lock_guard<std::mutex> lk(sub_mu_);
    auto it = edit_hold_until_ms_.find(session_id + ":" + first_id);
    if (it != edit_hold_until_ms_.end() && it->second > now_epoch_ms()) {
      return std::nullopt;  // Respect 10s edit-hold lease.
    }
  }
  delete_queued_message(session_id, first_id);
  return msgs[0];
}

json JournalEngine::fork_session(const std::string& source_session_id,
                                 const std::string& new_session_id,
                                 const std::string& up_to_item_id) {
  auto src = get_session(source_session_id);
  if (!src) return json{{"error", {{"code", "not_found"}, {"message", "Source session not found"}}}};
  SessionMeta dst = *src;
  dst.session_id = new_session_id;
  dst.epoch = 1;
  dst.next_seq = 1;
  dst.created_at = now_epoch_ms();
  dst.updated_at = dst.created_at;
  upsert_session(dst);

  json marker{{"kind", "notice"}, {"presentation", "forked-from"}, {"sourceSessionId", source_session_id}, {"upToItemId", up_to_item_id}};
  append_item(new_session_id, "fork_" + generate_uuid_v4().substr(0, 8), marker);
  return json{{"ok", true}, {"sessionId", new_session_id}, {"presentation", "forked-from"}};
}

json JournalEngine::rewind_session(const std::string& session_id, const std::string& before_turn_id) {
  auto meta = get_session(session_id);
  if (!meta) return json{{"error", {{"code", "not_found"}, {"message", "Session not found"}}}};
  int64_t new_epoch = meta->epoch + 1;
  {
    std::lock_guard<std::mutex> lk(db_.mutex());
    // Rotate epoch and copy items before target turn into new epoch.
    storage::Stmt st(db_.raw(),
                     "SELECT item_id, sequence, sequence_index, observed_at, body_json FROM journal_items "
                     "WHERE session_id=?1 AND epoch=?2 ORDER BY sequence ASC, sequence_index ASC;");
    st.bind_text(1, session_id);
    st.bind_int64(2, meta->epoch);
    int64_t seq = 1;
    while (st && st.step() == SQLITE_ROW) {
      std::string iid = st.col_text(0);
      json body = json::parse(st.col_text(4), nullptr, false);
      // Pitfall #30: skip <local-command-caveat> (isMeta: true) on rewind.
      if (body.is_object() && body.value("isMeta", false)) continue;
      if (!before_turn_id.empty() &&
          (iid == before_turn_id || body.value("turnId", "") == before_turn_id)) {
        break;
      }
      storage::Stmt ins(db_.raw(),
                        "INSERT INTO journal_items(session_id,epoch,sequence,sequence_index,item_id,body_json,observed_at) "
                        "VALUES(?1,?2,?3,?4,?5,?6,?7);");
      ins.bind_text(1, session_id);
      ins.bind_int64(2, new_epoch);
      ins.bind_int64(3, seq++);
      ins.bind_int64(4, st.col_int64(2));
      ins.bind_text(5, iid);
      ins.bind_text(6, st.col_text(4));
      ins.bind_int64(7, st.col_int64(3));
      ins.step();
    }
    storage::Stmt upd(db_.raw(), "UPDATE sessions SET epoch=?2, next_seq=?3, updated_at=?4 WHERE session_id=?1;");
    upd.bind_text(1, session_id);
    upd.bind_int64(2, new_epoch);
    upd.bind_int64(3, seq);
    upd.bind_int64(4, now_epoch_ms());
    upd.step();
  }
  {
    std::lock_guard<std::mutex> lk(sub_mu_);
    delta_caches_.erase(session_id);  // Clear delta LRU on epoch rotation (Pitfall #4).
  }
  notify_session(session_id, json{{"type", "epoch"}, {"sessionId", session_id}, {"epoch", new_epoch}});
  return json{{"ok", true}, {"sessionId", session_id}, {"epoch", new_epoch}};
}

json JournalEngine::rewind_checkpoint(const std::string& session_id, const std::string& turn_id) {
  return json{{"ok", true}, {"sessionId", session_id}, {"turnId", turn_id}};
}

uint64_t JournalEngine::subscribe(const std::string& session_id, std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lk(sub_mu_);
  uint64_t id = next_sub_++;
  subs_[id] = {session_id, std::move(cb)};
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
  std::lock_guard<std::mutex> lk(sub_mu_);
  uint64_t id = next_sub_++;
  status_subs_[id] = std::move(cb);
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
