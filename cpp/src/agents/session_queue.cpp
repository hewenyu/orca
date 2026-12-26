#include "agents/agent_session_service.hpp"

#include <algorithm>

namespace sunshine::agents {
namespace {

json queued_send(const std::string& sid, const json& card) {
  json send{{"sessionId", sid}, {"clientMessageId", card.at("id")}, {"body", card.at("body")}};
  if (card.contains("executionOptions")) send["selection"] = card.at("executionOptions");
  return send;
}

}  // namespace

void AgentSessionService::schedule(const std::string& sid, int64_t delay_ms) {
  std::lock_guard lock(queue_mu_);
  if (stopping_) return;
  ready_[sid] = std::chrono::steady_clock::now() + std::chrono::milliseconds(delay_ms);
  queue_cv_.notify_one();
}

void AgentSessionService::watch_queue() {
  std::unique_lock lock(queue_mu_);
  while (!stopping_) {
    if (ready_.empty()) {
      queue_cv_.wait(lock, [&] { return stopping_ || !ready_.empty(); });
      continue;
    }
    auto next = std::min_element(ready_.begin(), ready_.end(),
                                 [](const auto& a, const auto& b) { return a.second < b.second; });
    auto due = next->second;
    if (due > std::chrono::steady_clock::now()) {
      queue_cv_.wait_until(lock, due);
      continue;
    }
    auto sid = next->first;
    ready_.erase(next);
    lock.unlock();
    try {
      drain(sid);
    } catch (const std::exception&) {
      journal_.pause_queue(sid, "failed");
    }
    lock.lock();
  }
}

void AgentSessionService::drain(const std::string& sid) {
  std::lock_guard lock(gate(sid).mutex);
  auto meta = journal_.get_session(sid);
  if (!meta || active(*meta) || !journal_.queue_pause(sid).empty()) return;
  auto cards = journal_.list_queued_messages(sid, true);
  if (cards.empty() || cards.front().value("paused", false)) return;
  auto id = string_field(cards.front(), "messageId");
  auto hold = journal_.hold_remaining(sid, id);
  if (hold) return schedule(sid, hold);
  auto sent = send_message(queued_send(sid, cards.front()), true);
  if (sent.contains("error")) {
    journal_.update_queued_message(sid, id, {{"state", "returned"}, {"paused", true},
                                            {"pausedReason", "send_failed"}, {"returnedReason", sent["error"]["message"]}});
    journal_.pause_queue(sid, "failed");
  }
}

json AgentSessionService::change_queue(const SessionMeta& m, const std::string& method, const json& p) {
  const auto& sid = m.session_id;
  auto id = string_field(p, "messageId", string_field(p, "id"));
  if (method == "agentSession.queuedMessagesResume") {
    bool resumed = journal_.pause_queue(sid, "");
    schedule(sid);
    return {{"ok", true}, {"resumed", resumed}};
  }
  if (method == "agentSession.queuedMessageEditHold") {
    auto result = journal_.hold_queued_message(sid, id, p);
    schedule(sid);
    return result;
  }
  if (method == "agentSession.queuedMessageDelete") {
    auto result = journal_.delete_queued_message(sid, id);
    schedule(sid);
    return result;
  }
  auto cards = journal_.list_queued_messages(sid, true);
  auto locate = [&](const std::string& key) {
    return std::find_if(cards.begin(), cards.end(), [&](const json& row) { return row["id"] == key; });
  };
  auto it = locate(id);
  if (it == cards.end()) return {{"messageId", id}, {"status", "gone"}};
  if (method == "agentSession.queuedMessageMove") {
    int to = p.value("toIndex", 0);
    bool after = p.contains("afterMessageId");
    if (after || p.contains("beforeMessageId")) {
      auto neighbor = string_field(p, after ? "afterMessageId" : "beforeMessageId");
      auto target = locate(neighbor);
      if (target == cards.end() && !neighbor.empty()) return {{"messageId", id}, {"status", "stale"}};
      to = static_cast<int>(target - cards.begin()) + (after ? 1 : 0) - (target > it ? 1 : 0);
    }
    auto result = journal_.move_queued_message(sid, id, to);
    schedule(sid);
    return result;
  }
  if (method == "agentSession.queuedMessageUpdate") {
    auto body = it->at("body");
    if (body.contains("command")) return failure("invalid_params", "Queued commands cannot be edited");
    auto digest = [&]() {
      return JournalEngine::compute_envelope_fingerprint("agentSession.send",
          {{"envelope", {{"sessionId", sid}}}, {"body", body}});
    };
    if (p.contains("expectedBodyFingerprint") && p["expectedBodyFingerprint"] != digest()) {
      return {{"messageId", id}, {"status", "changed"}};
    }
    auto text = trim_end(string_field(p, "text", string_field(p.value("patch", json::object()), "text")));
    if (m.provider == "claude" && ClaudeStreamAdapter::is_blocked_slash_command(text)) {
      return failure("blocked_command", "Cannot send /clear, /reset, or /new");
    }
    json blocks = json::array();
    if (!trim(text).empty()) blocks.push_back({{"type", "text"}, {"text", text}});
    for (const auto& block : body.at("blocks")) {
      if (block.at("type") != "text") blocks.push_back(block);
    }
    if (blocks.empty()) return failure("invalid_params", "Cannot queue an empty message");
    body["blocks"] = std::move(blocks);
    if (auto error = validate_message(body); !error.is_null()) return error;
    auto result = journal_.update_queued_message(sid, id, {{"body", body}, {"state", "waiting"},
                                                            {"paused", nullptr}, {"pausedReason", nullptr},
                                                            {"returnedReason", nullptr}, {"returnedRejection", nullptr}});
    result["fingerprint"] = digest();
    schedule(sid);
    return result;
  }
  if (journal_.hold_remaining(sid, id)) return failure("agent_session_conflict", "Message is being edited");
  return send_message(queued_send(sid, *it), true);
}

}  // namespace sunshine::agents
