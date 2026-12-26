#include "agents/journal_engine.hpp"

#include "common/uuid.hpp"

namespace sunshine::agents {
namespace {

bool copy_range(storage::SqliteDb& db, const SessionMeta& source, const std::string& target,
                int64_t epoch, int64_t through, int64_t floor, const json& cursor) {
  if (!db.exec("BEGIN IMMEDIATE")) return false;
  storage::Stmt copy(db.raw(),
      "INSERT INTO journal_items(session_id,epoch,sequence,sequence_index,item_id,body_json,observed_at,"
      "revision,changed_seq,turn_item_id,provider_checkpoint) SELECT ?3,?4,sequence,sequence_index,item_id,body_json,"
      "observed_at,revision,sequence,turn_item_id,provider_checkpoint FROM journal_items "
      "WHERE session_id=?1 AND epoch=?2 AND sequence<=?5 AND sequence>?6 AND COALESCE(json_extract(body_json,'$.isMeta'),0)=0");
  copy.bind_text(1, source.session_id);
  copy.bind_int64(2, source.epoch);
  copy.bind_text(3, target);
  copy.bind_int64(4, epoch);
  copy.bind_int64(5, through);
  copy.bind_int64(6, floor);
  storage::Stmt update(db.raw(), "UPDATE sessions SET epoch=?2,next_seq=?3,updated_at=?4,"
                                 "resume_cursor_json=COALESCE(?5,resume_cursor_json),state='idle' WHERE session_id=?1");
  update.bind_text(1, target);
  update.bind_int64(2, epoch);
  update.bind_int64(3, through + 1);
  update.bind_int64(4, now_epoch_ms());
  if (!cursor.is_null()) update.bind_text(5, cursor.dump());
  if (copy.step() != SQLITE_DONE || update.step() != SQLITE_DONE ||
      sqlite3_changes(db.raw()) != 1 || !db.exec("COMMIT")) {
    db.exec("ROLLBACK");
    return false;
  }
  return true;
}

}  // namespace

std::string JournalEngine::original_source(const std::string& source, int64_t sequence) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt find(db_.raw(),
      "SELECT json_extract(body_json,'$.forkedFrom.sessionId') FROM journal_items WHERE session_id=?1 "
      "AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) AND sequence>?2 "
      "AND json_extract(body_json,'$.presentation')='forked-from' ORDER BY sequence LIMIT 1");
  find.bind_text(1, source);
  find.bind_int64(2, sequence);
  return find.step() == SQLITE_ROW ? find.col_text(0) : source;
}

bool JournalEngine::copy_history(const std::string& source, const std::string& dest, const std::string& through, int64_t epoch) {
  std::lock_guard events(events_mu_);
  auto src = get_session(source);
  auto target = get_session(dest);
  auto last = get_item(source, through);
  auto floor = context_floor(source);
  if (!src || src->epoch != epoch || !target || target->next_seq != 1 || last.value("sequence", int64_t{0}) <= floor) return false;
  std::lock_guard lock(db_.mutex());
  return copy_range(db_, *src, dest, target->epoch, last.at("sequence"), floor, nullptr);
}

int64_t JournalEngine::context_floor(const std::string& sid) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(),
      "SELECT sequence FROM journal_items WHERE session_id=?1 AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) "
      "AND json_extract(body_json,'$.contextClear') IS NOT NULL ORDER BY sequence DESC LIMIT 1");
  st.bind_text(1, sid);
  return st.step() == SQLITE_ROW ? st.col_int64(0) : 0;
}

json JournalEngine::clear_context(const std::string& sid, const std::string& operation) {
  std::lock_guard events(events_mu_);
  auto m = get_session(sid);
  if (!m) return {{"error", {{"code", "not_found"}, {"message", "Missing chat"}}}};
  auto epoch = m->epoch + 1;
  auto now = now_epoch_ms();
  json divider{{"kind", "status"}, {"tone", "info"}, {"text", "Context cleared"},
               {"contextClear", {{"operationId", operation}, {"afterFence", fence(epoch)}, {"clearedAt", now}}}};
  {
    std::lock_guard lock(db_.mutex());
    auto failed = [] {
      return json{{"error", {{"code", "storage_error"}, {"message", "Could not clear the conversation"}}}};
    };
    if (!db_.exec("BEGIN IMMEDIATE")) return failed();
    storage::Stmt keep(db_.raw(), "UPDATE journal_items SET epoch=?3 WHERE session_id=?1 AND epoch=?2");
    keep.bind_text(1, sid);
    keep.bind_int64(2, m->epoch);
    keep.bind_int64(3, epoch);
    storage::Stmt insert(db_.raw(),
        "INSERT INTO journal_items(session_id,epoch,sequence,item_id,body_json,observed_at) VALUES(?1,?2,?3,?4,?5,?6)");
    insert.bind_text(1, sid);
    insert.bind_int64(2, epoch);
    insert.bind_int64(3, m->next_seq);
    insert.bind_text(4, "clear_" + operation);
    insert.bind_text(5, divider.dump());
    insert.bind_int64(6, now);
    storage::Stmt update(db_.raw(), "UPDATE sessions SET epoch=?2,next_seq=next_seq+1,updated_at=?3,"
                                    "resume_cursor_json='{}',state='idle' WHERE session_id=?1 AND epoch=?4");
    update.bind_text(1, sid);
    update.bind_int64(2, epoch);
    update.bind_int64(3, now);
    update.bind_int64(4, m->epoch);
    if (keep.step() != SQLITE_DONE || insert.step() != SQLITE_DONE || update.step() != SQLITE_DONE ||
        sqlite3_changes(db_.raw()) != 1 || !db_.exec("COMMIT")) {
      db_.exec("ROLLBACK");
      return failed();
    }
  }
  {
    std::lock_guard lock(sub_mu_);
    delta_caches_.erase(sid);
  }
  retry_activities_.erase(sid);
  pause_reasons_.erase(sid);
  notify_reset(sid);
  wake_waits();
  return {{"ok", true}, {"command", "clear"}, {"state", "completed"}};
}

json JournalEngine::rewind_target(const std::string& sid, const std::string& target) {
  if (target.empty()) return nullptr;
  std::lock_guard lock(db_.mutex());
  storage::Stmt find(db_.raw(),
      "SELECT body_json FROM journal_items WHERE session_id=?1 AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) "
      "AND sequence>COALESCE((SELECT MAX(h.sequence) FROM journal_items h WHERE h.session_id=?1 AND h.epoch=journal_items.epoch "
      "AND (json_extract(h.body_json,'$.contextClear') IS NOT NULL OR json_extract(h.body_json,'$.presentation')='forked-from')),0) "
      "AND json_extract(body_json,'$.kind')='turn' AND (item_id=?2 OR json_extract(body_json,'$.userItemId')=?2 "
      "OR json_extract(body_json,'$.providerTurnId')=?2) ORDER BY sequence DESC LIMIT 1");
  find.bind_text(1, sid);
  find.bind_text(2, target);
  if (find.step() != SQLITE_ROW) return nullptr;
  auto turn = json::parse(find.col_text(0));
  if (!turn.contains("userItemId") || turn["state"] == "running") return nullptr;
  return turn;
}

json JournalEngine::rewind_session(const std::string& sid, const std::string& before, const json& cursor) {
  std::lock_guard events(events_mu_);
  auto meta = get_session(sid);
  auto target = get_item(sid, before);
  if (!meta || !target.contains("sequence")) {
    return {{"error", {{"code", "not_found"}, {"message", "Missing rewind boundary"}}}};
  }
  auto last = target.at("sequence").get<int64_t>() - 1;
  int64_t next_epoch = meta->epoch + 1;
  {
    std::lock_guard lock(db_.mutex());
    if (!copy_range(db_, *meta, sid, next_epoch, last, 0, cursor)) {
      if (meta->provider != "codex") {
        return {{"error", {{"code", "storage_error"}, {"message", "Could not save the conversation rewind"}}}};
      }
      return {{"error", {{"code", "agent_session_operation_unknown"},
                         {"message", "Codex rewound the thread but the journal could not be updated"}}}};
    }
  }
  {
    std::lock_guard lock(sub_mu_);
    delta_caches_.erase(sid);
  }
  retry_activities_.erase(sid);
  pause_reasons_.erase(sid);
  notify_reset(sid);
  wake_waits();
  return {{"ok", true}, {"sessionId", sid}, {"itemId", before},
          {"epoch", std::to_string(next_epoch)}, {"sequence", last}, {"filesRestored", false}};
}

json JournalEngine::rewind_checkpoint(const std::string& sid, const std::string& turn) {
  return {{"ok", true}, {"sessionId", sid}, {"turnId", turn},
          {"canRestoreFiles", false}, {"reason", "unsupported"}};
}

}  // namespace sunshine::agents
