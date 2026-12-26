#include "agents/claude_stream_adapter.hpp"

#include "common/uuid.hpp"

namespace sunshine::agents {

void ClaudeStreamAdapter::prompt(const std::shared_ptr<LiveClaude>& live, const json& frame) {
  const auto& request = frame.at("request");
  auto id = string_field(frame, "request_id");
  auto tool_id = string_field(request, "tool_use_id");
  auto send = [weak = std::weak_ptr(live), id, tool_id](json decision) {
    auto session = weak.lock();
    if (!session) return false;
    if (!tool_id.empty()) decision["toolUseID"] = tool_id;
    return session->process.send({{"type", "control_response"},
      {"response", {{"subtype", "success"}, {"request_id", id}, {"response", std::move(decision)}}}});
  };
  if (string_field(request, "subtype") != "can_use_tool") {
    live->process.send({{"type", "control_response"},
        {"response", {{"subtype", "error"}, {"request_id", id}, {"error", "Unsupported Claude control request"}}}});
    return;
  }
  auto tool = string_field(request, "tool_name");
  auto input = request.value("input", json::object());
  if (!live->in_flight || live->cancelling || tool.empty() || !input.is_object()) {
    send({{"behavior", "deny"}, {"message", "No active turn or invalid tool request"}});
    return;
  }
  if (!live->planning && should_auto_approve(live->mode, tool, request.value("requires_user_interaction", false))) {
    send({{"behavior", "allow"}, {"updatedInput", input}});
    return;
  }
  const auto key = "claude_prompt_" + generate_uuid_v4();
  live->prompts[id] = key;
  if (tool == "AskUserQuestion") {
    auto questions = question_choices(input.value("questions", json::array()), true);
    if (questions.empty()) {
      send({{"behavior", "deny"}, {"message", "No questions were provided"}});
      return;
    }
    json body{{"kind", "question"}, {"question", questions[0]["question"]},
              {"questions", questions}, {"options", questions[0]["options"]}};
    live->ask(key, body, request, [input, send, questions](const json& reply) {
      if (reply.value("cancelled", false)) {
        return send({{"behavior", "deny"}, {"message", "The user dismissed these questions. End your turn and wait."}});
      }
      json values = json::object();
      if (!decode_answers(reply, questions, values, true)) return false;
      json updated = input;
      json answers = json::object();
      for (size_t index = 0; index < questions.size(); ++index) {
        const auto& question = questions[index];
        auto qid = question.at("id").get<std::string>();
        if (!values.contains(qid)) continue;
        const auto& source = input["questions"].at(index);
        auto name = string_field(source, "question", string_field(source, "header", "question-" + std::to_string(index + 1)));
        answers[name] = question["multiSelect"] == true ? values[qid] : values[qid].at(0);
      }
      updated["answers"] = std::move(answers);
      return send({{"behavior", "allow"}, {"updatedInput", std::move(updated)}});
    });
    return;
  }

  const bool plan = tool == "ExitPlanMode";
  auto suggestions = request.value("permission_suggestions", json::array());
  bool allow_session = !plan && suggestions.is_array() && !suggestions.empty();
  auto choices = json::array({prompt_option("allow", plan ? "Approve plan" : "Allow once", "", "allow_once")});
  if (allow_session) {
    auto choice = prompt_option("allowForSession", "Allow for this session", "", "allow_always");
    choice["sessionOnly"] = true;
    choices.push_back(choice);
  }
  choices.push_back(prompt_option("deny", plan ? "Keep planning" : "Deny", "", "reject_once"));
  choices.push_back(prompt_option("cancel", "Cancel"));
  json body{{"kind", "approval"}, {"toolName", tool}, {"title", plan ? "Approve this plan?" : tool},
            {"detail", input.dump(2)}, {"options", choices}, {"declineFeedback", true}};
  auto plan_text = string_field(input, "plan");
  if (plan && !plan_text.empty()) body["subject"] = {{"kind", "plan"}, {"text", plan_text}};
  if (request.value("requires_user_interaction", false)) body["personOnly"] = true;
  live->ask(key, body, request, [weak = std::weak_ptr(live), send, input, plan, allow_session,
                                  suggestions](const json& reply) {
    auto selected = string_field(reply, "selectedOptionId");
    if (reply.value("cancelled", false)) selected = "cancel";
    if (selected == "deny" || selected == "cancel") {
      std::string message = plan && selected == "deny" ? "Keep planning and revise the plan."
                            : plan ? "The user dismissed the plan. End your turn and wait."
                                   : "User denied this action.";
      auto feedback = string_field(reply, "feedback");
      if (!feedback.empty()) message += "\n" + feedback;
      return send({{"behavior", "deny"}, {"message", message}});
    }
    if (selected != "allow" && !(allow_session && selected == "allowForSession")) return false;
    json decision{{"behavior", "allow"}, {"updatedInput", input}};
    if (selected == "allowForSession") {
      auto permissions = suggestions;
      for (auto& suggestion : permissions) {
        if (!suggestion.is_object()) return false;
        suggestion["destination"] = "session";
      }
      decision["updatedPermissions"] = std::move(permissions);
    }
    if (!send(std::move(decision))) return false;
    if (plan) {
      if (auto session = weak.lock()) {
        auto mode = session->mode == "full-access" ? "bypassPermissions" :
                    session->mode == "accept-edits" ? "acceptEdits" : session->mode == "auto" ? "auto" : "default";
        auto id = generate_uuid_v4();
        {
          std::lock_guard lock(session->info_mu);
          session->permission_request = id;
        }
        if (!session->process.send({{"type", "control_request"}, {"request_id", id},
                                    {"request", {{"subtype", "set_permission_mode"}, {"mode", mode}}}})) {
          session->journal.append_item(session->session_id, "status_" + id,
              {{"kind", "status"}, {"tone", "error"}, {"text", "Claude Code could not change permission mode"}});
        }
      }
    }
    return true;
  });
}

}  // namespace sunshine::agents
