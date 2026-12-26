#include "agents/claude_stream_adapter.hpp"

#include "common/uuid.hpp"

namespace sunshine::agents {
namespace {

std::string prompt_uuid(const std::string& sid, const std::string& request) {
  std::string key = "orca:";
  for (char c : request) {
    if (c == ':') key += "%3A";
    else key += c;
  }
  return stable_uuid(json::array({"orca-claude:prompt", sid, key}).dump());
}

}  // namespace

bool ClaudeStreamAdapter::send_prompt(const std::string& sid, const std::vector<std::string>& texts,
                                      const json& images, const std::string& request, const json& body,
                                      bool steer, json& submission, std::string& err) {
  auto live = sessions_.get(sid);
  if (!live || !live->process.alive()) {
    err = "Claude Code session not running";
    return false;
  }
  for (const auto& text : texts) {
    if (is_blocked_slash_command(text)) {
      err = "This slash command cannot run inside structured chat";
      return false;
    }
  }
  std::lock_guard lock(live->turn_mu);
  if (live->in_flight != steer || live->cancelling) {
    err = "Claude Code turn changed before delivery";
    return false;
  }
  auto uuid = prompt_uuid(sid, request);
  json user{{"type", "user"}, {"uuid", uuid}, {"session_id", live->claude_uuid},
            {"priority", resolve_steer_priority(steer ? "now" : "next", live->compacting)},
            {"parent_tool_use_id", nullptr},
            {"message", {{"role", "user"}, {"content", build_user_message_content(texts, images)}}}};
  submission = journal_.begin_turn(sid, request, body, steer);
  if (!live->process.send(user)) {
    err = "Could not send prompt to Claude Code";
    return false;
  }
  if (steer) live->pending_steers.insert(uuid);
  live->in_flight = true;
  return true;
}

void ClaudeStreamAdapter::LiveClaude::result(const json& frame) {
  pending_steers.erase(string_field(frame, "user_message_uuid"));
  auto ids = frame.find("user_message_uuids");
  if (ids != frame.end() && ids->is_array()) {
    for (const auto& id : *ids) {
      if (id.is_string()) pending_steers.erase(id.get_ref<const std::string&>());
    }
  }
  const auto reason = string_field(frame, "terminal_reason");
  if (reason == "aborted_streaming" || reason == "aborted_tools") {
    if (pending_steers.empty()) return end_turn("cancellation");
    // Claude Code interrupts the previous step before acknowledging a priority "now" message.
    flush_all();
    message_id.clear();
    received_content = false;
    held_abort = true;
    return;
  }
  if (cancelling) return end_turn("cancellation");
  auto subtype = string_field(frame, "subtype");
  auto text = string_field(frame, "result");
  if (frame.value("is_error", false) || subtype.starts_with("error")) {
    if (text.empty()) {
      for (const auto& error : frame.value("errors", json::array())) {
        if (!text.empty()) text += "\n";
        text += provider_error(error);
      }
    }
    return end_turn("failure", text.empty() ? "Claude Code failed: " + subtype : text);
  }
  if (!received_content && !text.empty()) flush("claude_" + generate_uuid_v4(), text);
  end_turn("success");
}

void ClaudeStreamAdapter::LiveClaude::end_turn(const std::string& outcome, const std::string& error) {
  in_flight = false;
  held_abort = false;
  received_content = false;
  message_id.clear();
  prompts.clear();
  tool_items.clear();
  pending_steers.clear();
  finish(outcome, error);
}

bool ClaudeStreamAdapter::cancel_turn(const std::string& sid) {
  auto live = sessions_.get(sid);
  if (!live) return false;
  std::lock_guard lock(live->turn_mu);
  if (!live->in_flight) return false;
  if (live->cancelling.exchange(true)) return true;
  if (live->process.send({{"type", "control_request"}, {"request_id", generate_uuid_v4()},
                          {"request", {{"subtype", "interrupt"}}}})) return true;
  live->cancelling = false;
  return false;
}

}  // namespace sunshine::agents
