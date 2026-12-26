#include "agents/agent_session_service.hpp"
#include "common/uuid.hpp"

#include <algorithm>

namespace sunshine::agents {

json AgentSessionService::mutate(const std::string& method, const json& p) {
  auto sid = string_field(p, "sessionId");
  if (method == "agentSession.send") return send_message(p);
  auto m = journal_.get_session(sid);
  if (!m) return failure("not_found", "Agent session not found");
  if (method == "agentSession.setOption") return change_option(*m, p);
  if (method == "agentSession.delete") {
    stop_session(*m);
    if (!journal_.delete_session(sid)) return failure("storage_error", "Cannot delete session");
    hooks_.publish_activity("chat:" + sid, nullptr);
    if (!m->worktree_id.empty() && !m->tab_id.empty()) tabs_.remove_tab(m->worktree_id, m->tab_id);
    return {{"ok", true}, {"outcome", "deleted"}};
  }
  if (method == "agentSession.respondToApproval") return answer(*m, p, "approval");
  if (method == "agentSession.respondToQuestion") return answer(*m, p, "question");
  if (method == "agentSession.cancel") {
    if (p.contains("prompt")) {
      auto target = p.at("prompt");
      target["cancelled"] = true;
      return answer(*m, target, "");
    }
    if (!active(*m)) return failure("agent_session_conflict", "No active turn to cancel");
    auto turn = journal_.latest_turn(sid);
    if (p.contains("turnId") && (!turn.is_object() || turn["turn"]["turnId"] != p["turnId"])) {
      return failure("agent_session_checkpoint_stale", "The active turn changed");
    }
    bool sent = m->provider == "antigravity" ? agy_.cancel_turn(sid) :
                m->provider == "codex" ? codex_.cancel_turn(sid) : claude_.cancel_turn(sid);
    if (!sent) return failure("agent_session_conflict", "The turn ended before it could be cancelled");
    return {{"ok", true}, {"cancelled", true}};
  }
  if (method == "agentSession.conversationCommand") {
    auto command = string_field(p, "command");
    if (command == "compact" && m->provider != "antigravity") {
      auto instructions = string_field(p, "instructions");
      if (p.contains("instructions") && (m->provider != "claude" || instructions.empty())) {
        return failure("invalid_params", "This command does not accept these compaction instructions");
      }
      if (active(*m) && string_field(p, "delivery") != "queue-if-active") {
        return failure("agent_session_conflict", "Cannot compact while a turn is active");
      }
      auto result = send_message(p, false, true);
      if (result.contains("error")) return result;
      const auto& receipt = result.at("value");
      json value{{"command", "compact"}, {"state", "completed"}};
      if (receipt.contains("queued")) value["queued"] = receipt.at("queued");
      if (!result.value("accepted", false)) value["error"] = receipt.at("submission").at("reason");
      return {{"ok", true}, {"value", value}};
    }
    if (command != "clear") return failure("unsupported", "Unsupported conversation command");
    auto op = string_field(p, "clientOperationId");
    if (op.empty() || op.size() > 512 || p.contains("instructions")) {
      return failure("invalid_params", "A clear operation requires an ID and takes no arguments");
    }
    if (active(*m) || !journal_.list_queued_messages(sid).empty()) {
      return failure("agent_session_conflict", "Finish the current turn and review queued messages before clearing");
    }
    stop_session(*m);
    auto cleared = journal_.clear_context(sid, op);
    if (!cleared.contains("error")) hooks_.publish_activity("chat:" + sid, nullptr);
    return cleared;
  }
  if (method == "agentSession.rewind") return rewind(*m, p);
  if (method == "agentSession.rewindCheckpoint") return journal_.rewind_checkpoint(sid, string_field(p, "turnId"));
  if (method.starts_with("agentSession.queued")) return change_queue(*m, method, p);
  if (method == "agentSession.reveal") {
    auto workspace = catalog_.find_worktree(m->worktree_id);
    if (m->worktree_id.empty() || !workspace || workspace->value("isArchived", false) ||
        string_field(*workspace, "path") != m->cwd || string_field(*workspace, "id") != m->worktree_id) {
      return failure("not_found", "The original workspace is unavailable");
    }
    if (m->tab_id.empty()) {
      m->tab_id = generate_uuid_v4();
      if (!journal_.bind_legacy_tab(sid, m->tab_id)) return failure("storage_error", "Cannot restore chat tab");
    }
    tabs_.upsert_tab(m->worktree_id, {{"id", m->tab_id}, {"tabId", m->tab_id}, {"type", "agent-session"},
                                     {"agent", m->provider}, {"sessionId", sid}, {"title", m->title}});
    return {{"ok", true}, {"tabId", m->tab_id}, {"sessionId", sid}, {"agent", m->provider},
            {"workspaceId", m->worktree_id}};
  }
  return failure("unsupported", "Chat operation unavailable on this host");
}

json AgentSessionService::answer(const SessionMeta& m, const json& p, const std::string& kind) {
  const auto& sid = m.session_id;
  auto id = string_field(p, "itemId", string_field(p, "approvalId", string_field(p, "requestId")));
  auto item = journal_.get_item(sid, id);
  auto body = item.value("body", json::object());
  auto actual = string_field(body, "kind");
  if ((actual != "question" && actual != "approval") || (!kind.empty() && kind != actual && p.contains("envelope"))) {
    return failure("invalid_params", "Unknown chat request");
  }
  if (string_field(body.value("resolution", json::object()), "state") != "pending") {
    return failure("agent_session_already_resolved", "Request already answered");
  }
  if ((p.contains("expectedRevision") || p.contains("envelope")) &&
      (!p.contains("expectedRevision") || p.at("expectedRevision") != item.at("revision"))) {
    return failure("agent_session_item_revision_stale", "Request changed before it was answered");
  }
  json answer{{"sessionId", sid}, {"approvalId", id}, {"expectedRevision", item.at("revision")}};
  auto selected = string_field(p, "optionId", string_field(p, "selectedOptionId"));
  if (!selected.empty()) answer["selectedOptionId"] = selected;
  if (p.value("cancelled", false)) answer["cancelled"] = true;
  if (p.contains("feedback")) answer["feedback"] = p.at("feedback");
  if (p.contains("answers")) answer["answers"] = p.at("answers");
  auto& partial = gate(sid).partial_answers;
  if (m.provider == "codex" && actual == "question" && !p.contains("envelope") && p.contains("questionId")) {
    auto qid = string_field(p, "questionId");
    auto value = string_field(p, "answer", selected);
    const auto& questions = body.at("questions");
    if (value.empty() || std::none_of(questions.begin(), questions.end(), [&](const auto& q) { return q["id"] == qid; })) {
      return failure("invalid_params", "Unknown or empty answer");
    }
    auto& group = partial[sid];
    if (!group.is_object() || group.value("itemId", "") != id) group = {{"itemId", id}, {"answers", json::object()}};
    group["answers"][qid] = value;
    if (group["answers"].size() != questions.size()) return {{"ok", true}, {"requestId", id}, {"pending", true}};
    answer["answers"] = group["answers"];
  }
  auto result = dock_.answer_approval(answer);
  if (!result.value("ok", false)) return result;
  partial.erase(sid);
  auto updated = journal_.get_item(sid, id);
  return {{"ok", true}, {"requestId", id}, {"itemId", id}, {"resolution", updated.at("body").at("resolution")}};
}

json AgentSessionService::change_option(SessionMeta m, const json& p) {
  if (active(m)) return failure("agent_session_conflict", "Change chat options after the active turn ends");
  auto key = string_field(p, "key");
  auto value = string_field(p, "value");
  if (key == "mode" && value == "plan" && m.provider != "antigravity") {
    m.planning = true;
  } else if (key == "mode" || key == "permissionMode") {
    if (!valid_mode(m.provider, value)) return failure("invalid_params", "Unsupported permission mode");
    m.mode = value;
    if (key == "mode") m.planning = false;
  } else if (key == "interactionMode" && m.provider != "antigravity" && (value == "default" || value == "plan")) {
    m.planning = value == "plan";
  } else if (key == "model") m.model = value;
  else if (key == "effort") m.effort = value;
  else return failure("unsupported", "Unsupported chat option");
  stop_session(m);
  if (!journal_.update_options(m)) return failure("storage_error", "Cannot save chat options");
  auto result = options(m);
  result["ok"] = true;
  return result;
}

json AgentSessionService::rewind(const SessionMeta& m, const json& p) {
  const auto& sid = m.session_id;
  if (p.value("restoreFiles", false)) return failure("unsupported", "File restoration is unavailable");
  if (active(m) || !journal_.list_queued_messages(sid).empty()) {
    return failure("agent_session_conflict", "Finish the current turn and clear the queue before rewinding");
  }
  if (p.contains("expectedEpoch") && string_field(p, "expectedEpoch") != std::to_string(m.epoch)) {
    return failure("agent_session_checkpoint_stale", "The chat was already rewound");
  }
  auto requested = string_field(p, "itemId", string_field(p, "beforeTurnId", string_field(p, "turnId")));
  auto target = journal_.rewind_target(sid, requested);
  if (target.is_null()) return failure("invalid_params", "No matching turn to rewind");
  json cursor = nullptr;
  if (m.provider == "codex") {
    if (string_field(target, "providerTurnId").empty()) return failure("invalid_params", "Missing Codex turn");
    std::string err;
    if (!ensure_running(m, err) || !codex_.revert_before_turn(sid, target.at("providerTurnId"), err)) {
      return failure("agent_session_operation_invalid", err);
    }
  } else {
    auto item = journal_.get_item(sid, target.at("userItemId"));
    if (!item.contains("sequence")) return failure("invalid_params", "No matching message to rewind");
    cursor = journal_.checkpoint_cursor(m, item.at("sequence").get<int64_t>() - 1);
    if (cursor.is_null() || (m.provider == "claude" && !cursor.empty() &&
                             !ClaudeStreamAdapter::checkpoint_exists(m.cwd, cursor, chat_environment(launch_policy())))) {
      return failure("agent_session_operation_invalid", "The retained conversation has no usable checkpoint");
    }
    stop_session(m);
  }
  auto result = journal_.rewind_session(sid, target.at("userItemId"), cursor);
  if (!result.contains("error")) hooks_.publish_activity("chat:" + sid, nullptr);
  return result;
}

}  // namespace sunshine::agents
