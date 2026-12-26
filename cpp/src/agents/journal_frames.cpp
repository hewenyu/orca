#include "agents/journal_engine.hpp"
#include "agents/tool_journal.hpp"

#include "common/uuid.hpp"

#include <algorithm>
#include <stdexcept>

namespace sunshine::agents {
namespace {
constexpr auto kRow = "SELECT item_id,sequence,sequence_index,observed_at,body_json,revision,turn_item_id,MAX(sequence,changed_seq),epoch FROM journal_items ";

json cursor(int64_t epoch, int64_t sequence) {
  return {{"epoch", std::to_string(epoch)}, {"sequence", sequence}};
}

bool busy(const std::string& state) {
  return state != "idle" && state != "error";
}

json from_db(const std::string& input) {
  auto result = json::parse(input, nullptr, false);
  if (result.is_discarded()) throw std::runtime_error("Unreadable journal entry");
  return result;
}

json render_body(const std::string& input, const std::string& id) {
  auto body = from_db(input);
  if (body.contains("role") && !body.contains("kind")) body["kind"] = "message";
  const auto kind = body.value("kind", "");
  // v4 wrote terminal turn rows without a provider ID. Use only the local journal identity on replay.
  if (kind == "turn" && !body.contains("turnId")) {
    body["turnId"] = id;
    if (body.value("outcome", "") == "failed") body["outcome"] = "failure";
  }
  if ((kind == "approval" || kind == "question") && !body.contains("options") &&
      body.contains("requestId") && body.contains("resolution") && !body.at("resolution").contains("selectedOptionId")) {
    auto tool = body.value("toolName", "");
    std::string title = kind == "question" ? "This earlier question" : "This earlier approval request";
    if (!tool.empty()) title = "The earlier " + tool + " request";
    return {{"kind", "status"}, {"text", title + " is no longer active."}};
  }
  return body;
}
}  // namespace

json JournalEngine::read_row(storage::Stmt& st, int64_t epoch) {
  auto body = render_body(st.col_text(4), st.col_text(0));
  json row{{"itemId", st.col_text(0)}, {"sequence", st.col_int64(1)},
           {"sequenceIndex", st.col_int64(2)}, {"observedAt", st.col_int64(3)},
           {"body", std::move(body)}, {"revision", st.col_int64(5)}, {"epoch", std::to_string(epoch ? epoch : st.col_int64(8))}};
  if (!st.col_text(6).empty()) row["turnScope"] = {{"kind", "turn"}, {"turnItemId", st.col_text(6)}};
  return row;
}

json JournalEngine::last_reply(const std::string& sid) {
  auto floor = context_floor(sid);
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(),
      "SELECT body_json FROM journal_items WHERE session_id=?1 AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) "
      "AND sequence>?2 AND json_extract(body_json,'$.role')='assistant' ORDER BY sequence DESC LIMIT 1");
  st.bind_text(1, sid);
  st.bind_int64(2, floor);
  if (st.step() != SQLITE_ROW) return nullptr;
  auto body = from_db(st.col_text(0));
  std::string text;
  for (const auto& block : body.value("blocks", json::array())) {
    if (block.value("type", "") != "text") continue;
    if (!text.empty()) text += "\n";
    text += block.value("text", "");
  }
  return text.empty() ? json(nullptr) : json(text);
}

json JournalEngine::get_item(const std::string& sid, const std::string& id) {
  std::lock_guard lock(db_.mutex());
  // Every new item starts with a miss. A reverse sequence scan for ORDER BY
  // would visit the whole chat on every append. Sort only rows for this ID.
  auto sql = std::string(kRow) +
      "INDEXED BY idx_journal_item_id WHERE session_id=?1 AND item_id=?2 "
      "AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) ORDER BY sequence DESC LIMIT 1";
  storage::Stmt st(db_.raw(), sql.c_str());
  st.bind_text(1, sid);
  st.bind_text(2, id);
  if (!st || st.step() != SQLITE_ROW) {
    return {{"error", {{"code", "not_found"}, {"message", "Journal item not found"}}}};
  }
  return read_row(st, 0);
}

json JournalEngine::latest_turn(const std::string& sid) {
  auto floor = context_floor(sid);
  std::lock_guard lock(db_.mutex());
  storage::Stmt st(db_.raw(),
      "SELECT item_id,observed_at,body_json FROM journal_items "
      "WHERE session_id=?1 AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) "
      "AND sequence>?2 AND json_extract(body_json,'$.kind')='turn' ORDER BY sequence DESC LIMIT 1");
  st.bind_text(1, sid);
  st.bind_int64(2, floor);
  if (!st || st.step() != SQLITE_ROW) return nullptr;
  return {{"itemId", st.col_text(0)}, {"observedAt", st.col_int64(1)}, {"turn", render_body(st.col_text(2), st.col_text(0))}};
}

json JournalEngine::append_item(const std::string& sid, const std::string& id, const json& body, int index, const json& checkpoint) {
  return write_item(sid, id, body, index, checkpoint, {});
}

void JournalEngine::open_prompt(const std::string& sid, const std::string& id, const json& body,
                                const std::function<void()>& register_approval) {
  write_item(sid, id, body, 0, nullptr, register_approval);
}

json JournalEngine::write_item(const std::string& sid, const std::string& id, const json& body,
                               int index, const json& checkpoint, const std::function<void()>& on_prompt_ready) {
  std::lock_guard events(events_mu_);
  auto session = get_session(sid);
  if (!session) throw std::runtime_error("Unknown journal session");
  const auto seq = session->next_seq;
  auto previous = get_item(sid, id);
  const bool revision = previous.contains("itemId");
  auto now = now_epoch_ms();
  std::string turn;
  if (body.value("kind", "") == "turn") {
    turn = id;
  } else if (busy(session->state)) {
    auto latest = latest_turn(sid);
    if (!latest.is_null() && latest["turn"].value("state", "") == "running") {
      turn = latest.value("itemId", "");
    }
  }
  {
    std::lock_guard lock(db_.mutex());
    if (!db_.exec("BEGIN IMMEDIATE")) throw std::runtime_error("Cannot start journal write");
    storage::Stmt write(db_.raw(), revision
        ? "UPDATE journal_items SET body_json=?6,revision=revision+1,changed_seq=?3,provider_checkpoint=?9 "
          "WHERE session_id=?1 AND epoch=?2 AND item_id=?5 AND sequence=?4"
        : "INSERT INTO journal_items(session_id,epoch,sequence,sequence_index,item_id,body_json,observed_at,turn_item_id,provider_checkpoint) "
          "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)");
    write.bind_text(1, sid);
    write.bind_int64(2, session->epoch);
    write.bind_int64(3, seq);
    write.bind_int64(4, revision ? previous.at("sequence").get<int64_t>() : index);
    write.bind_text(5, id);
    write.bind_text(6, body.dump());
    if (!checkpoint.is_null()) write.bind_text(9, checkpoint.dump());
    if (!revision) {
      write.bind_int64(7, now);
      write.bind_text(8, turn);
    }
    storage::Stmt update(db_.raw(), on_prompt_ready
        ? "UPDATE sessions SET next_seq=?2, updated_at=?3, state='waiting_input' WHERE session_id=?1"
        : "UPDATE sessions SET next_seq=?2, updated_at=?3 WHERE session_id=?1");
    update.bind_text(1, sid);
    update.bind_int64(2, seq + 1);
    update.bind_int64(3, now);
    if (write.step() != SQLITE_DONE || update.step() != SQLITE_DONE || !db_.exec("COMMIT")) {
      db_.exec("ROLLBACK");
      throw std::runtime_error("Cannot persist journal item");
    }
  }
  // Both subscribers may answer immediately. Install the handler after commit,
  // before publishing chat frames, and keep concurrent replies behind events_mu_.
  if (on_prompt_ready) on_prompt_ready();
  auto row = get_item(sid, id);
  row["epoch"] = std::to_string(session->epoch);
  // A synchronous worker subscriber can already have published the resolution.
  if (on_prompt_ready && (!row.contains("body") || row["body"]["resolution"]["state"] != "pending")) return row;
  publish(sid, json::array({row}));
  if (on_prompt_ready) {
    auto current = get_session(sid);
    if (current && current->state == "waiting_input") notify_status(sid, current->state);
  }
  return row;
}

json JournalEngine::pending_items(const std::string& sid) {
  std::lock_guard lock(db_.mutex());
  // Keep the predicate identical to idx_journal_pending_prompts. Both live
  // frames and history pages need pending items even outside the visible page.
  std::string sql = std::string(kRow) +
      "WHERE session_id=?1 AND epoch=(SELECT epoch FROM sessions WHERE session_id=?1) "
      "AND json_extract(body_json,'$.kind') IN ('question','approval') "
      "AND json_extract(body_json,'$.resolution.state')='pending' ORDER BY sequence";
  storage::Stmt st(db_.raw(), sql.c_str());
  st.bind_text(1, sid);
  json items = json::array();
  while (st && st.step() == SQLITE_ROW) {
    auto item = read_row(st, 0);
    if (item.at("body").contains("resolution")) items.push_back(std::move(item));
  }
  return items;
}

json JournalEngine::current_requests(const std::string& sid) {
  std::lock_guard events(events_mu_);
  auto session = get_session(sid);
  if (!session) return {{"error", {{"code", "not_found"}, {"message", "Session not found"}}}};
  auto requests = pending_items(sid);
  auto version = std::to_string(generation_) + "-" + std::to_string(session->epoch) + "-" + std::to_string(session->next_seq);
  json marker{{"contract", "agent-session.current-requests.v1"}, {"sessionId", sid},
              {"epoch", std::to_string(session->epoch)}, {"publisher", std::to_string(generation_)},
              {"revision", session->next_seq}, {"owner", "local"}, {"version", version}};
  return {{"requests", requests}, {"marker", marker}, {"json", requests.dump()}, {"nextCursor", nullptr}};
}

json JournalEngine::frame_fields(const SessionMeta& session) {
  const auto& sid = session.session_id;
  auto queued = list_queued_messages(sid);
  auto pause = queue_pause(sid);
  bool blocked = queued.empty() || !pause.empty() || queued[0].value("paused", false) ||
                 hold_remaining(sid, queued[0].at("id")) > 0;
  json ids = json::array();
  for (const auto& item : pending_items(sid)) ids.push_back(item.at("itemId"));
  return {{"sessionId", sid}, {"fence", fence(session.epoch)}, {"hostNow", now_epoch_ms()},
          {"latestTurn", latest_turn(sid)}, {"actionablePromptIds", ids}, {"working", busy(session.state)},
          {"queuedMessages", queued}, {"queuePause", pause.empty() ? json(nullptr) : json{{"reason", pause}}},
          {"nextQueuedMessageId", blocked ? json(nullptr) : queued[0].at("id")}};
}

json JournalEngine::history(const json& params) {
  std::lock_guard events(events_mu_);
  const std::string sid = params.value("sessionId", "");
  auto session = get_session(sid);
  if (!session) return {{"error", {{"code", "not_found"}, {"message", "Session not found"}}}};
  const auto epoch = session->epoch;
  auto direction = params.value("direction", "tail");
  auto requested = params.value("cursor", json::object());
  bool stale = (direction == "before" || direction == "after") &&
               requested.value("epoch", "") != std::to_string(epoch);
  if (stale) direction = "tail";
  int limit = std::clamp(params.value("limit", 40), 1, 500);
  const bool after = direction == "after";
  const bool backwards = direction == "tail" || direction == "before";
  const auto bound = direction == "before" || after ? requested.value("sequence", int64_t{0}) :
                     backwards ? session->next_seq : 0;
  auto items = json::array(), submissions = json::array();
  constexpr size_t page_budget = (2048 - 64) * 1024;
  size_t page_bytes = 0;
  int64_t last_change = bound;
  bool extra = false;
  {
    std::lock_guard lock(db_.mutex());
    const auto sql = std::string(kRow) + "WHERE session_id=?1 AND epoch=?2 AND sequence>=?5 AND " +
        (backwards ? "sequence<?3 ORDER BY sequence DESC, sequence_index DESC" :
         after ? "MAX(sequence,changed_seq)>?3 ORDER BY MAX(sequence,changed_seq), sequence_index" :
                 "sequence>?3 ORDER BY sequence, sequence_index") + " LIMIT ?4";
    storage::Stmt st(db_.raw(), sql.c_str());
    st.bind_text(1, sid);
    st.bind_int64(2, epoch);
    st.bind_int64(3, bound);
    st.bind_int64(4, limit + 1);
    st.bind_int64(5, params.value("fromSequence", int64_t{0}));
    while (st && st.step() == SQLITE_ROW) {
      if (items.size() == static_cast<size_t>(limit)) { extra = true; break; }
      auto row = read_row(st, epoch);
      limit_tool_details(row);
      page_bytes += row.dump().size() + 1;
      if (!items.empty() && page_bytes > page_budget) { extra = true; break; }
      items.push_back(std::move(row));
      last_change = st.col_int64(7);
    }
    if (backwards) std::reverse(items.begin(), items.end());
    storage::Stmt sub(db_.raw(), "SELECT submission_json FROM agent_requests WHERE session_id=?1 AND request_id=?2");
    for (const auto& row : items) {
      if (row["body"].value("role", "") != "user") continue;
      sub.bind_text(1, sid);
      sub.bind_text(2, row["itemId"].get<std::string>());
      if (sub && sub.step() == SQLITE_ROW) submissions.push_back(from_db(sub.col_text(0)));
      sub.reset();
    }
  }
  auto head = cursor(epoch, session->next_seq - 1);
  auto oldest = items.empty() ? json(nullptr) : cursor(epoch, items.front()["sequence"]);
  auto newest = items.empty() ? json(nullptr) : cursor(epoch, items.back()["sequence"]);
  auto next = direction == "before" ? (items.empty() ? requested : oldest) :
              after && extra ? cursor(epoch, last_change) : head;
  json page = frame_fields(*session);
  page.update(json{{"epoch", std::to_string(epoch)}, {"direction", direction}, {"items", items},
                   {"removedItemIds", json::array()}, {"submissions", submissions},
                   {"window", {{"oldest", oldest}, {"newest", newest}, {"nextCursor", next}}},
                   {"liveCursor", head}, {"hasOlder", backwards && extra}, {"hasNewer", !backwards && extra},
                   {"hasMore", extra}});
  json result{{"ok", !stale}, {"page", std::move(page)}};
  if (stale) result["reset"] = "epoch_changed";
  return result;
}

void JournalEngine::set_retry_activity(const std::string& sid, json activity) {
  std::lock_guard events(events_mu_);
  if (activity.is_null()) {
    if (!retry_activities_.erase(sid)) return;
  } else {
    auto latest = latest_turn(sid);
    if (!latest.is_object() || latest.at("turn").value("state", "") != "running") return;
    activity["turnId"] = latest.at("turn").at("turnId");
    retry_activities_[sid] = std::move(activity);
  }
  publish(sid);
}

json JournalEngine::retry_activity(const std::string& sid) {
  auto it = retry_activities_.find(sid);
  return it == retry_activities_.end() ? json(nullptr) : it->second;
}

json JournalEngine::snapshot(const std::string& sid) {
  std::lock_guard events(events_mu_);
  auto result = history({{"sessionId", sid}, {"limit", 100}});
  if (result.contains("error")) return result;
  auto& page = result["page"];
  json event{{"type", "snapshot"}, {"sessionId", sid}, {"activity", retry_activity(sid)}};
  for (const char* key : {"fence", "hostNow", "latestTurn", "actionablePromptIds", "working",
                          "queuedMessages", "queuePause", "nextQueuedMessageId"}) {
    event[key] = page.at(key);
  }
  event["page"] = std::move(page);
  return event;
}

void JournalEngine::notify_reset(const std::string& sid) {
  json frame = snapshot(sid);
  frame["type"] = "reset";
  frame["reset"] = "epoch_changed";
  notify_session(sid, frame);
}

void JournalEngine::publish(const std::string& sid, const json& items, const json& submissions) {
  std::lock_guard events(events_mu_);
  {
    std::lock_guard lock(sub_mu_);
    if (subs_.empty()) return;
  }
  auto session = get_session(sid);
  if (!session) return;
  auto event = frame_fields(*session);
  event["type"] = "batch";
  event["activity"] = retry_activity(sid);
  event["batch"] = {{"cursor", cursor(session->epoch, session->next_seq - 1)}, {"items", items},
                    {"removedItemIds", json::array()}, {"submissions", submissions}};
  for (auto& row : event["batch"]["items"]) limit_tool_details(row);
  notify_session(sid, event);
}

void JournalEngine::update_stream(const std::string& sid, const std::string& item_id,
                                  const std::string& text, bool completed, const json& checkpoint) {
  if (!completed && !is_live_text_shown(sid)) return;
  append_item(sid, item_id, {{"kind", "message"}, {"role", "assistant"},
                             {"state", completed ? "completed" : "running"},
                             {"blocks", json::array({json{{"type", "text"}, {"text", text}}})}}, 0, checkpoint);
}

}  // namespace sunshine::agents
