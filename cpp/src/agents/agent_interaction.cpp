#include "agents/agent_interaction.hpp"

#include "common/uuid.hpp"

#include <algorithm>
#include <set>

namespace sunshine::agents {

void AgentInteraction::ask(const std::string& id, json body, const json& request, Reply reply) {
  body["approvalId"] = id;
  body["requestId"] = id;
  body["resolution"] = {{"state", "pending"}, {"selectedOptionId", nullptr},
                        {"resolvedAt", nullptr}, {"resolvedBy", nullptr}};
  if (body["kind"] == "approval") {
    if (!body.contains("title")) body["title"] = body.value("toolName", "Approval required");
    if (!body.contains("detail")) body["detail"] = nullptr;
  }
  orchestration::PendingApproval pending;
  pending.approval_id = id;
  pending.session_id = session_id;
  pending.request = request;
  pending.tool_name = string_field(body, "toolName", string_field(body, "title", "question"));
  if (body["kind"] == "approval") {
    pending.title = string_field(body, "title");
    pending.detail = string_field(body, "detail");
    for (const auto& option : body.value("options", json::array())) {
      auto intent = string_field(option, "intent");
      auto id = string_field(option, "id");
      if (intent == "allow_once") pending.decisions["allow"] = id;
      if (intent == "allow_always" && (id == "allowForSession" || id == "acceptForSession")) {
        pending.decisions["allowForSession"] = id;
      }
      if (intent == "reject_once") pending.decisions["deny"] = id;
    }
  }
  pending.deliver = [sid = session_id, id, &store = journal, reply = std::move(reply)](const json& answer) {
    return store.answer_prompt(sid, id, answer, reply);
  };
  journal.open_prompt(session_id, id, body, [&] { dock.register_approval(pending); });
}

void AgentInteraction::retry(json activity) {
  retrying_ = true;
  journal.set_retry_activity(session_id, std::move(activity));
}

void AgentInteraction::clear_retry() {
  if (!retrying_) return;
  retrying_ = false;
  journal.set_retry_activity(session_id, nullptr);
}

void AgentInteraction::finish(const std::string& outcome, const std::string& error) {
  retrying_ = false;
  flush_all();
  dock.drop_session_prompts(session_id);
  compacting = false;
  cancelling = false;
  journal.finish_turn(session_id, outcome, error);
}

void AgentInteraction::disconnected(const std::string& error) {
  flush_all();
  dock.drop_session_prompts(session_id);
  journal.fail_session(session_id, error);
}

void AgentInteraction::delta(const std::string& id, const std::string& text) {
  if (text.empty()) return;
  auto& buffer = chunks_[id];
  buffer += text;
  auto now = now_epoch_ms();
  auto& last = last_publish_[id];
  if (now - last >= 50) {
    journal.update_stream(session_id, id, buffer, false);
    last = now;
  }
}

void AgentInteraction::flush(std::string id, const std::string& text, const json& checkpoint) {
  std::string final = text.empty() ? std::move(chunks_[id]) : text;
  chunks_.erase(id);
  last_publish_.erase(id);
  if (!final.empty()) journal.update_stream(session_id, id, final, true, checkpoint);
}

void AgentInteraction::flush_all() {
  while (!chunks_.empty()) flush(chunks_.begin()->first);
}

json prompt_option(const std::string& id, const std::string& label,
                   const std::string& description, const std::string& intent) {
  json option{{"id", id}, {"label", label}};
  if (!description.empty()) option["description"] = description;
  if (!intent.empty()) option["intent"] = intent;
  return option;
}

json question_choices(const json& questions, bool claude) {
  json result = json::array();
  for (const auto& question : questions) {
    auto id = "q" + std::to_string(result.size() + 1);
    if (!claude) id = string_field(question, "id", id);
    auto text = string_field(question, "question", string_field(question, "prompt", "Question"));
    json options = json::array();
    if (question.contains("options") && question["options"].is_array()) {
      for (const auto& entry : question.at("options")) {
        auto key = id + ":choice-" + std::to_string(options.size() + 1);
        options.push_back(prompt_option(key, string_field(entry, "label"), string_field(entry, "description")));
      }
    }
    json q{{"id", id}, {"question", text}, {"multiSelect", question.value("multiSelect", false)},
           {"header", string_field(question, "header")}, {"options", options}};
    if (options.empty() || claude || question.value("isOther", false)) q["freeTextQuestionId"] = id;
    if (claude) q["skippable"] = true;
    result.push_back(std::move(q));
  }
  return result;
}

bool decode_answers(const json& reply, const json& questions, json& answers, bool claude) {
  if (!reply.contains("answers") || !reply["answers"].is_array() ||
      reply["answers"].size() != questions.size()) return false;
  std::set<std::string> seen;
  for (const auto& a : reply["answers"]) {
    auto id = string_field(a, "questionId");
    const auto it = std::find_if(questions.begin(), questions.end(),
                                 [&](const json& q) { return q["id"] == id; });
    if (it == questions.end() || !seen.insert(id).second) return false;
    const auto& q = *it;
    json values = json::array();
    if (!a.contains("optionIds") || !a["optionIds"].is_array()) return false;
    for (const auto& key : a["optionIds"]) {
      const auto& options = q["options"];
      auto picked = std::find_if(options.begin(), options.end(),
                                 [&](const json& opt) { return opt["id"] == key; });
      if (picked == options.end()) return false;
      auto label = picked->at("label").get<std::string>();
      auto description = string_field(*picked, "description");
      if (claude && !description.empty()) label += " — " + description;
      values.push_back(label);
    }
    auto other = trim(string_field(a, "other"));
    if (!other.empty()) {
      if (!q.contains("freeTextQuestionId")) return false;
      values.push_back(other);
    }
    if (values.empty() && !q.value("skippable", false)) return false;
    if (values.size() > 1 && !q.value("multiSelect", false)) return false;
    if (!values.empty()) answers[id] = std::move(values);
  }
  return !answers.empty();
}

}  // namespace sunshine::agents
