#include "agents/journal_engine.hpp"

#include "common/uuid.hpp"

#include <algorithm>

namespace sunshine::agents {

json JournalEngine::return_signed_out(const SessionMeta& meta, const std::string& id,
                                      const json& body, const std::string& error, bool from_queue) {
  std::lock_guard events(events_mu_);
  const auto& sid = meta.session_id;
  auto card_id = generate_uuid_v4();
  auto now = now_epoch_ms();
  json fact{{"kind", "notSignedIn"}, {"neverReachedAgent", true}};
  json card{{"id", card_id}, {"messageId", card_id}, {"body", body}, {"state", "returned"},
            {"returnedReason", error}, {"returnedRejection", fact}};
  auto fp = compute_envelope_fingerprint("agentSession.send", {{"envelope", {{"sessionId", sid}}}, {"body", body}});
  json sub{{"clientMessageId", id}, {"fence", fence(meta.epoch)}, {"payloadFingerprint", fp},
           {"dispatchState", "rejected"}, {"providerItemId", nullptr}, {"reason", error}, {"rejection", fact},
           {"keptAsQueuedMessageId", card_id}, {"submittedAt", now}, {"resolvedAt", now},
           {"submittedSequence", meta.next_seq}};
  {
    std::lock_guard lock(db_.mutex());
    auto failed = [] {
      return json{{"error", {{"code", "storage_error"}, {"message", "Could not return the unsent message"}}}};
    };
    if (!db_.exec("BEGIN IMMEDIATE")) return failed();
    storage::Stmt request(db_.raw(),
        "INSERT INTO agent_requests(session_id,request_id,turn_item_id,state,outcome,error,submission_json) "
        "VALUES(?1,?2,'','done','failure',?3,?4) ON CONFLICT(session_id,request_id) DO UPDATE SET "
        "state='done',outcome='failure',error=?3,submission_json=?4 WHERE agent_requests.state='queued'");
    request.bind_text(1, sid);
    request.bind_text(2, id);
    request.bind_text(3, error);
    request.bind_text(4, sub.dump());
    storage::Stmt remove(db_.raw(), "DELETE FROM queued_messages WHERE session_id=?1 AND msg_id=?2");
    remove.bind_text(1, sid);
    remove.bind_text(2, id);
    storage::Stmt insert(db_.raw(),
        "INSERT INTO queued_messages(session_id,msg_id,position,body_json,created_at) "
        "SELECT ?1,?2,COALESCE(MIN(position),1)-1,?3,?4 FROM queued_messages WHERE session_id=?1");
    insert.bind_text(1, sid);
    insert.bind_text(2, card_id);
    insert.bind_text(3, card.dump());
    insert.bind_int64(4, now);
    if (request.step() != SQLITE_DONE || sqlite3_changes(db_.raw()) != 1 ||
        (from_queue && (remove.step() != SQLITE_DONE || sqlite3_changes(db_.raw()) != 1)) ||
        insert.step() != SQLITE_DONE || !db_.exec("COMMIT")) {
      db_.exec("ROLLBACK");
      return failed();
    }
  }
  leases_.erase({sid, id});
  pause_reasons_[sid] = "failed";
  append_item(sid, "status_" + generate_uuid_v4(),
              {{"kind", "status"}, {"tone", "error"}, {"text", error}, {"failure", fact}});
  update_session_state(sid, "error");
  publish(sid, json::array(), json::array({sub}));
  wake_waits();
  return sub;
}

json JournalEngine::enqueue_message(const std::string& sid, const json& msg) {
  std::lock_guard events(events_mu_);
  auto id = msg.value("id", generate_uuid_v4());
  json card = msg;
  card["id"] = card["messageId"] = id;
  card["state"] = "waiting";
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt ins(db_.raw(),
        "INSERT INTO queued_messages(session_id,msg_id,position,body_json,created_at) "
        "SELECT ?1,?2,COALESCE(MAX(position),-1)+1,?3,?4 FROM queued_messages WHERE session_id=?1");
    ins.bind_text(1, sid);
    ins.bind_text(2, id);
    ins.bind_text(3, card.dump());
    ins.bind_int64(4, now_epoch_ms());
    if (ins.step() != SQLITE_DONE) {
      return {{"error", {{"code", "queue_failed"}, {"message", "Could not enqueue this message"}}}};
    }
  }
  card.erase("executionOptions");
  card["position"] = list_queued_messages(sid).size() - 1;
  publish(sid);
  return card;
}

json JournalEngine::list_queued_messages(const std::string& sid, bool with_options) {
  json out = json::array();
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(), "SELECT body_json,msg_id FROM queued_messages WHERE session_id=?1 ORDER BY position,created_at");
  st.bind_text(1, sid);
  while (st && st.step() == SQLITE_ROW) {
    auto card = json::parse(st.col_text(0));
    if (!with_options) card.erase("executionOptions");
    card["id"] = card["messageId"] = st.col_text(1);
    card["position"] = out.size();
    if (!card.contains("state")) card["state"] = "waiting";
    out.push_back(std::move(card));
  }
  return out;
}

json JournalEngine::update_queued_message(const std::string& sid, const std::string& id, const json& patch) {
  std::lock_guard events(events_mu_);
  json card;
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt sel(db_.raw(), "SELECT body_json FROM queued_messages WHERE session_id=?1 AND msg_id=?2");
    sel.bind_text(1, sid);
    sel.bind_text(2, id);
    if (!sel || sel.step() != SQLITE_ROW) return {{"status", "gone"}, {"messageId", id}};
    card = json::parse(sel.col_text(0));
    if (patch.contains("body")) card.erase("body");
    card.merge_patch(patch);
    storage::Stmt put(db_.raw(), "UPDATE queued_messages SET body_json=?3 WHERE session_id=?1 AND msg_id=?2");
    put.bind_text(1, sid);
    put.bind_text(2, id);
    put.bind_text(3, card.dump());
    if (put.step() != SQLITE_DONE) return {{"status", "changed"}, {"messageId", id}};
  }
  publish(sid);
  wake_waits();
  card.erase("executionOptions");
  return {{"ok", true}, {"message", card}, {"messageId", id}, {"status", "updated"}};
}

json JournalEngine::delete_queued_message(const std::string& sid, const std::string& id) {
  std::lock_guard events(events_mu_);
  bool deleted;
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt del(db_.raw(), "DELETE FROM queued_messages WHERE session_id=?1 AND msg_id=?2");
    del.bind_text(1, sid);
    del.bind_text(2, id);
    deleted = del.step() == SQLITE_DONE && sqlite3_changes(db_.raw()) == 1;
  }
  leases_.erase({sid, id});
  if (list_queued_messages(sid).empty()) pause_reasons_.erase(sid);
  publish(sid);
  wake_waits();
  return {{"ok", true}, {"messageId", id}, {"deleted", deleted}};
}

json JournalEngine::move_queued_message(const std::string& sid, const std::string& id, int to) {
  std::lock_guard events(events_mu_);
  auto cards = list_queued_messages(sid);
  auto it = std::find_if(cards.begin(), cards.end(), [&](const json& c) { return c["id"] == id; });
  if (it == cards.end()) return {{"messageId", id}, {"status", "gone"}};
  to = std::clamp(to, 0, static_cast<int>(cards.size()) - 1);
  if (it - cards.begin() == to) return {{"messageId", id}, {"status", "unchanged"}};
  auto card = *it;
  cards.erase(it);
  cards.insert(cards.begin() + to, card);
  {
    std::lock_guard lock(db_.mutex());
    bool ok = db_.exec("BEGIN IMMEDIATE");
    storage::Stmt put(db_.raw(), "UPDATE queued_messages SET position=?3 WHERE session_id=?1 AND msg_id=?2");
    int index = 0;
    for (const auto& row : cards) {
      put.bind_text(1, sid);
      put.bind_text(2, row.at("id").get<std::string>());
      put.bind_int64(3, index++);
      ok = ok && put.step() == SQLITE_DONE;
      put.reset();
    }
    if (!ok || !db_.exec("COMMIT")) {
      db_.exec("ROLLBACK");
      return {{"messageId", id}, {"status", "stale"}};
    }
  }
  publish(sid);
  return {{"messageId", id}, {"status", "moved"}};
}

int64_t JournalEngine::hold_remaining(const std::string& sid, const std::string& id) {
  std::lock_guard events(events_mu_);
  auto it = leases_.find({sid, id});
  if (it == leases_.end()) return 0;
  auto delta = it->second.until - now_epoch_ms();
  if (delta > 0) return delta;
  leases_.erase(it);
  return 0;
}

json JournalEngine::hold_queued_message(const std::string& sid, const std::string& id, const json& p) {
  std::lock_guard events(events_mu_);
  auto action = p.value("action", "acquire");
  auto owner = p.value("editId", "");
  auto key = std::make_pair(sid, id);
  auto remaining = hold_remaining(sid, id);
  if (remaining && leases_.at(key).owner != owner) return {{"status", "changed"}};
  if (action == "release") {
    leases_.erase(key);
    publish(sid);
    return {{"status", "released"}};
  }
  if (action == "renew" && !remaining) return {{"status", "expired"}};
  if (action != "acquire" && action != "renew") return {{"status", "not-editable"}};
  const auto cards = list_queued_messages(sid);
  auto it = std::find_if(cards.begin(), cards.end(), [&](const json& c) { return c["id"] == id; });
  if (it == cards.end()) return {{"status", "gone"}};
  auto fingerprint = compute_envelope_fingerprint("agentSession.send",
      {{"envelope", {{"sessionId", sid}}}, {"body", it->at("body")}});
  if (p.contains("expectedBodyFingerprint") && p["expectedBodyFingerprint"] != fingerprint) return {{"status", "changed"}};
  int64_t lease = std::clamp(p.value("leaseMs", int64_t{10000}), int64_t{100}, int64_t{10000});
  leases_[key] = {owner, now_epoch_ms() + lease};
  publish(sid);
  return {{"status", "held"}, {"fingerprint", fingerprint}, {"leaseDurationMs", lease}, {"remainingMs", lease}};
}

std::string JournalEngine::queue_pause(const std::string& sid) {
  std::lock_guard events(events_mu_);
  auto it = pause_reasons_.find(sid);
  return it == pause_reasons_.end() ? "" : it->second;
}

bool JournalEngine::pause_queue(const std::string& sid, const std::string& reason) {
  std::lock_guard events(events_mu_);
  bool changed = queue_pause(sid) != reason;
  if (reason.empty()) pause_reasons_.erase(sid);
  else pause_reasons_[sid] = reason;
  if (changed) publish(sid);
  return changed;
}

}  // namespace sunshine::agents
