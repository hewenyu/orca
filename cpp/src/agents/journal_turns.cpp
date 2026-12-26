#include "agents/journal_engine.hpp"

#include "common/uuid.hpp"

#include <algorithm>
#include <chrono>
#include <stdexcept>

namespace sunshine::agents {
namespace {

std::vector<std::string> unfinished_tools(storage::SqliteDb& db, const SessionMeta& session,
                                          const std::string& turn_id) {
  std::lock_guard lock(db.mutex());
  storage::Stmt query(db.raw(),
      "SELECT item_id FROM journal_items WHERE session_id=?1 AND epoch=?2 "
      "AND (turn_item_id=?3 OR ?4) AND json_extract(body_json,'$.kind')='tool-call' "
      "AND json_extract(body_json,'$.state')='running' ORDER BY sequence");
  query.bind_text(1, session.session_id);
  query.bind_int64(2, session.epoch);
  query.bind_text(3, turn_id);
  query.bind_int64(4, session.provider == "antigravity");
  std::vector<std::string> ids;
  while (query && query.step() == SQLITE_ROW) ids.push_back(query.col_text(0));
  return ids;
}

}  // namespace

bool JournalEngine::update_options(const SessionMeta& meta) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(), "UPDATE sessions SET mode=?2,model=?3,effort=?4,updated_at=?5,planning=?6 WHERE session_id=?1");
  st.bind_text(1, meta.session_id);
  st.bind_text(2, meta.mode);
  st.bind_text(3, meta.model);
  st.bind_text(4, meta.effort);
  st.bind_int64(5, now_epoch_ms());
  st.bind_int64(6, meta.planning ? 1 : 0);
  return st.step() == SQLITE_DONE && sqlite3_changes(db_.raw()) == 1;
}

void JournalEngine::record_request(const std::string& sid, const std::string& id,
                                   const std::string& turn, const std::string& state,
                                   const json& submission) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(),
      "INSERT INTO agent_requests(session_id,request_id,turn_item_id,state,submission_json) "
      "VALUES(?1,?2,?3,?4,?5) ON CONFLICT(session_id,request_id) DO UPDATE SET "
      "turn_item_id=excluded.turn_item_id,state=excluded.state,submission_json=excluded.submission_json "
      "WHERE agent_requests.state='queued'");
  st.bind_text(1, sid);
  st.bind_text(2, id);
  st.bind_text(3, turn);
  st.bind_text(4, state);
  st.bind_text(5, submission.dump());
  if (st.step() != SQLITE_DONE || sqlite3_changes(db_.raw()) != 1) {
    throw std::runtime_error("Cannot record agent request");
  }
}

json JournalEngine::begin_turn(const std::string& sid, const std::string& id, const json& body, bool steer) {
  std::lock_guard events(events_mu_);
  auto session = get_session(sid);
  if (!session) throw std::runtime_error("Session no longer exists");
  int64_t now = now_epoch_ms();
  auto latest = latest_turn(sid);
  if (steer && (latest.is_null() || latest["turn"].value("state", "") != "running")) {
    throw std::runtime_error("The turn is no longer running");
  }
  auto turn = steer ? latest["itemId"].get<std::string>() : "turn_" + generate_uuid_v4();
  auto fp = compute_envelope_fingerprint("agentSession.send", {{"envelope", {{"sessionId", sid}}}, {"body", body}});
  json submission{{"clientMessageId", id}, {"fence", fence(session->epoch)}, {"payloadFingerprint", fp},
                  {"dispatchState", "accepted"}, {"providerItemId", id}, {"reason", nullptr},
                  {"submittedAt", now}, {"resolvedAt", now}, {"submittedSequence", session->next_seq},
                  {"answeredInTurn", {{"turnItemId", turn}, {"via", steer ? "steer" : "start"}}}};
  if (steer && session->provider == "antigravity") {
    submission["dispatchState"] = "pending";
    submission["providerItemId"] = nullptr;
    submission["resolvedAt"] = nullptr;
    submission.erase("answeredInTurn");
  }
  record_request(sid, id, turn, "working", submission);
  leases_.erase({sid, id});
  pause_reasons_.erase(sid);
  if (!steer) retry_activities_.erase(sid);
  append_item(sid, id, body);
  if (!steer) {
    append_item(sid, turn, {{"kind", "turn"}, {"state", "running"}, {"turnId", turn},
                            {"startedAt", now}, {"userItemId", id}});
  }
  update_session_state(sid, "working");
  publish(sid, json::array(), json::array({submission}));
  return submission;
}

void JournalEngine::identify_turn(const std::string& sid, const std::string& provider_id) {
  if (provider_id.empty()) return;
  std::lock_guard events(events_mu_);
  auto latest = latest_turn(sid);
  if (!latest.is_object()) return;
  auto& turn = latest.at("turn");
  if (turn.value("state", "") != "running" || turn.value("providerTurnId", "") == provider_id) return;
  turn["turnId"] = provider_id;
  turn["providerTurnId"] = provider_id;
  append_item(sid, latest["itemId"], turn);
}

bool JournalEngine::answer_prompt(const std::string& sid, const std::string& id, const json& answer,
                                  const std::function<bool(const json&)>& reply) {
  std::lock_guard events(events_mu_);
  auto item = get_item(sid, id);
  if (!item.contains("body") || item["body"]["resolution"]["state"] != "pending" ||
      answer.value("expectedRevision", item["revision"]) != item["revision"]) return false;
  if (!reply(answer)) return false;
  resolve_prompt(sid, id, answer, answer.value("cancelled", false));
  return true;
}

void JournalEngine::resolve_prompt(const std::string& sid, const std::string& id, const json& answer,
                                   bool cancelled) {
  std::lock_guard events(events_mu_);
  auto item = get_item(sid, id);
  if (!item.contains("body")) return;
  auto& body = item["body"];
  if (!body.contains("resolution") || body.at("resolution").value("state", "") != "pending") return;
  json result{{"state", cancelled ? "cancelled" : "resolved"}, {"resolvedAt", now_epoch_ms()},
              {"resolvedBy", cancelled ? json(nullptr) : json("local")},
              {"selectedOptionId", answer.value("selectedOptionId", json(nullptr))}};
  if (answer.contains("answers") && answer["answers"].is_array()) result["answers"] = answer["answers"];
  if (!cancelled) result["delivered"] = true;
  body["resolution"] = result;
  append_item(sid, id, body);
  if (pending_items(sid).empty()) {
    auto latest = latest_turn(sid);
    if (latest.is_object() && latest["turn"].value("state", "") == "running") {
      update_session_state(sid, "working");
    }
  }
}

void JournalEngine::finish_turn(const std::string& sid, const std::string& outcome,
                                const std::string& error) {
  std::lock_guard events(events_mu_);
  auto latest = latest_turn(sid);
  auto session = get_session(sid);
  if (!session) return;
  retry_activities_.erase(sid);
  if (session->provider == "antigravity") settle_steers(sid, false, outcome, error);
  for (const auto& item : pending_items(sid)) resolve_prompt(sid, item.at("itemId"), json::object(), true);
  if (!error.empty()) {
    append_item(sid, "status_" + generate_uuid_v4(),
                {{"kind", "status"}, {"tone", "error"}, {"text", error}});
  }
  if (latest.is_object() && latest["turn"].value("state", "") == "running") {
    for (const auto& id : unfinished_tools(db_, *session, latest.at("itemId"))) {
      auto body = get_item(sid, id).at("body");
      body["state"] = "failed";
      body["endedAs"] = outcome == "interruption" || outcome == "cancellation" ? "interrupted" : "unverifiable";
      append_item(sid, id, body);
    }
    auto& turn = latest.at("turn");
    turn["completedAt"] = now_epoch_ms();
    turn["state"] = outcome == "interruption" ? "interrupted" : "completed";
    if (outcome != "interruption") turn["outcome"] = outcome;
    append_item(sid, latest["itemId"], turn);
  }
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt st(db_.raw(),
        "UPDATE agent_requests SET state='done',outcome=?2,error=?3 WHERE session_id=?1 AND state='working'");
    st.bind_text(1, sid);
    st.bind_text(2, outcome);
    st.bind_text(3, error);
    st.step();
  }
  if (outcome != "success" && !list_queued_messages(sid).empty()) {
    pause_reasons_[sid] = outcome == "cancellation" ? "stopped" :
                          outcome == "interruption" ? "restarted" : "failed";
  }
  update_session_state(sid, outcome == "failure" || outcome == "interruption" ? "error" : "idle");
  wake_waits();
}

void JournalEngine::reject_request(const std::string& sid, const std::string& id,
                                     const std::string& reason) {
  std::lock_guard events(events_mu_);
  auto status = request_status(id, sid);
  if (!status.contains("submission")) return;
  auto sub = status.at("submission");
  sub["dispatchState"] = "rejected";
  sub["reason"] = reason;
  sub["resolvedAt"] = now_epoch_ms();
  sub.erase("answeredInTurn");
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt st(db_.raw(), "UPDATE agent_requests SET state='done',outcome='failure',error=?3,"
                                 "submission_json=?4 WHERE session_id=?1 AND request_id=?2");
    st.bind_text(1, sid);
    st.bind_text(2, id);
    st.bind_text(3, reason);
    st.bind_text(4, sub.dump());
    st.step();
  }
  publish(sid, json::array(), json::array({sub}));
  wake_waits();
}

void JournalEngine::fail_session(const std::string& sid, const std::string& error) {
  std::lock_guard events(events_mu_);
  auto session = get_session(sid);
  if (!session || session->state == "idle" || session->state == "error") return;
  finish_turn(sid, "failure", error);
}

json JournalEngine::request_status(const std::string& id, const std::string& sid) {
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(),
      "SELECT r.session_id,r.turn_item_id,r.state,r.outcome,r.error,r.submission_json,r.request_epoch,s.epoch,"
      "json_extract(e.response_json,'$.receipt.chat.fingerprint'),json_extract(q.body_json,'$.body'),"
      "CASE WHEN r.state='done' AND r.turn_item_id<>'' THEN EXISTS("
      "SELECT 1 FROM agent_requests other WHERE other.session_id=r.session_id "
      "AND other.turn_item_id=r.turn_item_id AND other.request_epoch=r.request_epoch "
      "AND other.request_id<>r.request_id AND json_extract(other.submission_json,'$.dispatchState')<>'rejected') END "
      "FROM agent_requests r JOIN sessions s ON s.session_id=r.session_id "
      "LEFT JOIN envelopes e ON e.client_operation_id=r.request_id "
      "LEFT JOIN queued_messages q ON q.session_id=r.session_id AND q.msg_id=r.request_id "
      "WHERE r.request_id=?1 AND (?2='' OR r.session_id=?2) LIMIT 2");
  st.bind_text(1, id);
  st.bind_text(2, sid);
  if (!st || st.step() != SQLITE_ROW) return nullptr;
  json result{{"sessionId", st.col_text(0)}, {"turnItemId", st.col_text(1)},
              {"requestId", id}, {"state", st.col_text(2)}};
  if (!st.col_text(3).empty()) result["outcome"] = st.col_text(3);
  if (!st.col_text(4).empty()) result["message"] = st.col_text(4);
  if (st.col_text(5) != "{}") result["submission"] = json::parse(st.col_text(5));
  if (st.col_int64(6) != st.col_int64(7)) result["fenced"] = true;
  if (st.col_int64(10)) result["shared"] = true;
  auto admitted = st.col_text(8);
  if (!admitted.empty()) {
    auto current = result.value("submission", json::object()).value("payloadFingerprint", "");
    auto queued = st.col_text(9);
    if (!queued.empty()) {
      current = compute_envelope_fingerprint("agentSession.send",
          {{"envelope", {{"sessionId", result["sessionId"]}}}, {"body", json::parse(queued)}});
    }
    if (!current.empty() && current != admitted) result["edited"] = true;
  }
  if (st.step() == SQLITE_ROW) return nullptr;
  return result;
}

void JournalEngine::wake_waits() {
  std::lock_guard lock(wait_mu_);
  waits_.notify_all();
}

void JournalEngine::stop_waits() {
  std::lock_guard lock(wait_mu_);
  stopping_ = true;
  waits_.notify_all();
}

json JournalEngine::wait_for_request(const std::string& id, int timeout_ms, const std::atomic<bool>* cancel) {
  auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout_ms);
  std::unique_lock lock(wait_mu_);
  for (;;) {
    if (cancel && cancel->load()) {
      return {{"error", {{"code", "cancelled"}, {"message", "The wait was cancelled"}}}};
    }
    auto status = request_status(id);
    if (status.is_null()) return {{"status", "unproven"}, {"requestId", id}, {"reason", "receipt_unavailable"}};
    const auto sid = status.at("sessionId").get<std::string>();
    status["orcaSessionId"] = sid;
    auto submission = status.value("submission", json::object());
    status.erase("submission");
    const bool shared = status.erase("shared") != 0;
    const auto dispatch = submission.value("dispatchState", "");
    if (status.value("fenced", false)) {
      status["state"] = status["status"] = "fenced";
      status["reason"] = "context_replaced";
      status.erase("outcome");
      return status;
    }
    if (status.value("edited", false)) {
      return {{"status", "unproven"}, {"reason", "edited"}, {"requestId", id}, {"orcaSessionId", sid}};
    }
    if (status["state"] == "done") {
      auto unresolved = [&](const char* reason) {
        status["status"] = "unproven";
        status["reason"] = reason;
        status.erase("outcome");
        return status;
      };
      if (dispatch == "rejected") {
        status["status"] = "refused";
        status["reason"] = "rejected_before_turn";
        status.erase("outcome");
        return status;
      }
      if (submission.empty() && status["turnItemId"] == "") return unresolved("removed");
      if (dispatch == "unknown") return unresolved("unattributed");
      if (status.value("outcome", "") == "interruption") return unresolved("interrupted");
      if (submission.contains("notAnswered")) return unresolved("shared_unattributed");
      const auto outcome = status.value("outcome", "");
      if (outcome != "success" && outcome != "failure" && outcome != "cancellation") {
        return unresolved("unread");
      }
      auto answered = submission.value("answeredInTurn", json::object());
      status["status"] = "done";
      status["turn"] = shared || answered.value("via", "") == "steer" ? "shared" : "own";
      return status;
    }
    if (stopping_) {
      status["state"] = "interrupted";
      status["status"] = "unproven";
      status["reason"] = "host_stopped";
      return status;
    }
    if (std::chrono::steady_clock::now() >= deadline) {
      status["timedOut"] = true;
      status["status"] = "timed_out";
      status["stage"] = status["state"] == "queued" ? "queued" :
                        dispatch == "pending" || status["turnItemId"] == "" ? "submitted" : "turn_running";
      if (status["stage"] != "turn_running") return status;
      auto pending = pending_items(sid);
      if (!pending.empty()) {
        status["blockedOn"] = pending.front()["body"]["kind"] == "question" ? "question" : "permission";
      }
      return status;
    }
    waits_.wait_until(lock, deadline);
  }
}

}  // namespace sunshine::agents
