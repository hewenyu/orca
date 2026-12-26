#include "agents/journal_engine.hpp"

#include "common/uuid.hpp"

#include <stdexcept>

namespace sunshine::agents {
namespace {

void write_one(sqlite3* db, storage::Stmt& stmt) {
  if (!stmt || stmt.step() != SQLITE_DONE || sqlite3_changes(db) != 1) {
    throw std::runtime_error("Cannot store the conversation boundary");
  }
}

void split_turn(sqlite3* db, const SessionMeta& session, const std::string& old_id,
                const std::string& next_id, const std::string& first, const std::string& outcome,
                const std::string& error, int64_t now, int64_t next_seq) {
  const auto& sid = session.session_id;
  storage::Stmt close(db,
      "UPDATE journal_items SET body_json=json_set(body_json,'$.state','completed',"
      "'$.completedAt',?4,'$.outcome',?5),revision=revision+1,changed_seq=?6 "
      "WHERE session_id=?1 AND epoch=?2 AND item_id=?3 AND json_extract(body_json,'$.state')='running'");
  close.bind_text(1, sid);
  close.bind_int64(2, session.epoch);
  close.bind_text(3, old_id);
  close.bind_int64(4, now);
  close.bind_text(5, outcome);
  close.bind_int64(6, session.next_seq);
  write_one(db, close);

  storage::Stmt settle(db, "UPDATE agent_requests SET state='done',outcome=?3,error=?4 "
                           "WHERE session_id=?1 AND turn_item_id=?2 AND state='working'");
  settle.bind_text(1, sid);
  settle.bind_text(2, old_id);
  settle.bind_text(3, outcome);
  settle.bind_text(4, error);
  if (settle.step() != SQLITE_DONE || sqlite3_changes(db) == 0) {
    throw std::runtime_error("Missing the preceding request");
  }

  const json turn{{"kind", "turn"}, {"state", "running"}, {"turnId", next_id},
                  {"startedAt", now}, {"userItemId", first}};
  storage::Stmt open(db,
      "INSERT INTO journal_items(session_id,epoch,sequence,item_id,body_json,observed_at,turn_item_id) "
      "VALUES(?1,?2,?3,?4,?5,?6,?4)");
  open.bind_text(1, sid);
  open.bind_int64(2, session.epoch);
  open.bind_int64(3, next_seq);
  open.bind_text(4, next_id);
  open.bind_text(5, turn.dump());
  open.bind_int64(6, now);
  write_one(db, open);

  storage::Stmt advance(db, "UPDATE sessions SET next_seq=?4,updated_at=?3 "
                            "WHERE session_id=?1 AND next_seq=?2");
  advance.bind_text(1, sid);
  advance.bind_int64(2, session.next_seq);
  advance.bind_int64(3, now);
  advance.bind_int64(4, next_seq + 1);
  write_one(db, advance);
}

}  // namespace

void JournalEngine::settle_steers(const std::string& sid, bool advance, const std::string& outcome,
                                   const std::string& error) {
  std::lock_guard events(events_mu_);
  const auto session = get_session(sid);
  if (!session || session->provider != "antigravity") return;
  const auto latest = latest_turn(sid);
  if (latest.is_null() || latest.at("turn").value("state", "") != "running") return;
  const auto old_id = latest.at("itemId").get<std::string>();
  const auto next_id = advance ? "turn_" + generate_uuid_v4() : old_id;
  const auto now = now_epoch_ms();
  auto submissions = json::array();
  {
    std::lock_guard lock(db_.mutex());
    auto* db = db_.raw();
    storage::Stmt pending(db,
        "SELECT submission_json FROM agent_requests WHERE session_id=?1 AND state='working' "
        "AND json_extract(submission_json,'$.dispatchState')='pending' AND turn_item_id=?2 "
        "ORDER BY json_extract(submission_json,'$.submittedSequence')");
    pending.bind_text(1, sid);
    pending.bind_text(2, old_id);
    int rc;
    while ((rc = pending.step()) == SQLITE_ROW) submissions.push_back(json::parse(pending.col_text(0)));
    if (rc != SQLITE_DONE) throw std::runtime_error("Cannot read pending steers");
    if (submissions.empty()) {
      if (advance) throw std::runtime_error("Missing the next prompt");
      return;
    }
    if (!db_.exec("BEGIN IMMEDIATE")) throw std::runtime_error("Cannot begin the next turn");
    try {
      const auto& first = submissions.front().at("clientMessageId");
      storage::Stmt assign(db, "UPDATE agent_requests SET turn_item_id=?3,submission_json=?4 "
                               "WHERE session_id=?1 AND request_id=?2 AND state='working'");
      storage::Stmt scope(db,
          "UPDATE journal_items SET turn_item_id=?4,sequence=?5,revision=revision+1,changed_seq=?5 "
          "WHERE session_id=?1 AND epoch=?2 AND item_id=?3");
      auto next_seq = session->next_seq + 1;
      for (auto& sub : submissions) {
        const auto& id = sub.at("clientMessageId").get_ref<const std::string&>();
        sub["resolvedAt"] = now;
        const bool unknown = !advance && (outcome == "interruption" || outcome == "failure");
        sub["dispatchState"] = unknown ? "unknown" : "accepted";
        if (unknown) {
          sub["reason"] = "The agent stopped before confirming delivery.";
          sub["recovered"] = true;
        } else {
          sub["providerItemId"] = id;
          if (!advance && outcome == "cancellation") sub["notAnswered"] = "stop";
          else sub["answeredInTurn"] = {{"turnItemId", next_id}, {"via", advance && first == id ? "start" : "steer"}};
        }
        assign.reset();
        assign.bind_text(1, sid);
        assign.bind_text(2, id);
        assign.bind_text(3, next_id);
        assign.bind_text(4, sub.dump());
        write_one(db, assign);
        if (!advance) continue;
        scope.reset();
        scope.bind_text(1, sid);
        scope.bind_int64(2, session->epoch);
        scope.bind_text(3, id);
        scope.bind_text(4, next_id);
        scope.bind_int64(5, next_seq++);
        write_one(db, scope);
      }
      if (advance) split_turn(db, *session, old_id, next_id, first, outcome, error, now, next_seq);
      if (!db_.exec("COMMIT")) throw std::runtime_error("Cannot commit prompt delivery");
    } catch (...) {
      db_.exec("ROLLBACK");
      throw;
    }
  }
  json items = json::array();
  if (advance) {
    items.push_back(get_item(sid, old_id));
    for (const auto& sub : submissions) items.push_back(get_item(sid, sub.at("clientMessageId")));
    items.push_back(get_item(sid, next_id));
  }
  publish(sid, items, submissions);
  wake_waits();
}

}  // namespace sunshine::agents
