#include "agents/agent_session_service.hpp"
#include "agents/message_skills.hpp"
#include "common/utf_hash.hpp"

#include <algorithm>

namespace sunshine::agents {
namespace {

json queued_send(const std::string& sid, const json& card) {
  json send{{"sessionId", sid}, {"clientMessageId", card.at("id")}, {"body", card.at("body")}};
  if (card.contains("executionOptions")) send["selection"] = card.at("executionOptions");
  return send;
}

std::string body_fingerprint(const std::string& sid, const json& body) {
  return JournalEngine::compute_envelope_fingerprint("agentSession.send",
      {{"envelope", {{"sessionId", sid}}}, {"body", body}});
}

bool valid_images(AttachmentStore& store, const std::string& sid, const json& images) {
  if (!images.is_array() || images.size() > AttachmentStore::kMaxImagesPerSession) return false;
  uint64_t bytes = 0;
  for (const auto& image : images) {
    if (string_field(image, "type") != "image-ref" || image.size() != (image.contains("alt") ? 3U : 2U)) return false;
    auto path = string_field(image, "path");
    if (path.empty() || utf8_to_utf16(path).size() > 4096) return false;
    if (image.contains("alt") &&
        (!image["alt"].is_string() || utf8_to_utf16(string_field(image, "alt")).size() > 512)) return false;
    auto attachment = store.read({{"sessionId", sid}, {"path", path}});
    if (!string_field(attachment, "mimeType").starts_with("image/")) return false;
    bytes += attachment.at("size").get<uint64_t>();
    if (bytes > AttachmentStore::kMaxTotalImageBytes) return false;
  }
  return true;
}

json edit_body(const json& original, const json& edit) {
  const auto& text = edit.at("text").get_ref<const std::string&>();
  std::string previous;
  bool placed = false;
  json blocks = json::array(), images = json::array();
  for (const auto& block : original.at("blocks")) {
    auto type = string_field(block, "type");
    if (type == "image-ref") {
      blocks.push_back(block);
      images.push_back(block);
    } else if (type == "text") {
      if (placed) previous += "\n";
      else blocks.push_back({{"type", "text"}, {"text", text}});
      previous += string_field(block, "text");
      placed = true;
    } else {
      return nullptr;
    }
  }
  if (!placed) blocks.insert(blocks.begin(), json{{"type", "text"}, {"text", text}});
  const auto& next_images = edit.contains("images") ? edit.at("images") : images;
  if (trim(text).empty() && next_images.empty()) return nullptr;
  json skills = json::array();
  if (edit.contains("skills")) skills = picked_message_skills(text, edit.at("skills"), true);
  if (text == previous && images == next_images &&
      (!edit.contains("skills") || skills == original.value("skills", json::array()))) return original;

  if (edit.contains("images")) {
    blocks = next_images;
    if (!trim(text).empty()) blocks.insert(blocks.begin(), json{{"type", "text"}, {"text", trim_end(text)}});
  }
  auto body = original;
  for (auto field : {"from", "typedBy", "origin", "asker", "connectorConversation", "leaveEligible",
                     "memorySource", "triggeredBy", "quoted", "skills"}) body.erase(field);
  body["blocks"] = std::move(blocks);
  if (!skills.empty()) body["skills"] = std::move(skills);
  return body;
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
    const auto& original = it->at("body");
    const auto& edit = p.contains("text") || !p.contains("patch") ? p : p.at("patch");
    const json not_editable{{"messageId", id}, {"status", "not-editable"}};
    if (original.contains("command") || string_field(original, "origin") == "automation-run") return not_editable;
    if (!edit.contains("text") || !edit.at("text").is_string() || string_field(edit, "text").size() > 256 * 1024) {
      return failure("invalid_params", "Expected an edited message up to 256 KiB.");
    }
    if (edit.contains("skills") && !valid_skill_refs(edit.at("skills"), true)) {
      return failure("invalid_params", "Invalid skill selection for the queued message.");
    }
    if (edit.contains("images") && !valid_images(attachments_, sid, edit.at("images"))) {
      return failure("invalid_params", "A selected image is missing or does not belong to this chat.");
    }
    auto body = edit_body(original, edit);
    if (body.is_null()) return not_editable;
    if (auto error = validate_message(body); !error.is_null()) return error;
    auto before = body_fingerprint(sid, original);
    auto after = body_fingerprint(sid, body);
    if (after == before) return {{"messageId", id}, {"status", "unchanged"}, {"fingerprint", after}};
    if (p.contains("expectedBodyFingerprint") && p["expectedBodyFingerprint"] != before) {
      return {{"messageId", id}, {"status", "changed"}};
    }
    if (m.provider == "claude" && ClaudeStreamAdapter::is_blocked_slash_command(string_field(edit, "text"))) {
      return failure("blocked_command", "Cannot send /clear, /reset, or /new");
    }
    auto result = journal_.update_queued_message(sid, id, {{"body", body}, {"state", "waiting"},
                                                            {"paused", nullptr}, {"pausedReason", nullptr},
                                                            {"returnedReason", nullptr}, {"returnedRejection", nullptr}});
    if (string_field(result, "status") == "updated") result["fingerprint"] = after;
    schedule(sid);
    return result;
  }
  if (journal_.hold_remaining(sid, id)) return failure("agent_session_conflict", "Message is being edited");
  return send_message(queued_send(sid, *it), true);
}

}  // namespace sunshine::agents
