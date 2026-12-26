#include "agents/agent_interaction.hpp"

#include "common/uuid.hpp"

#include <algorithm>
#include <set>

namespace sunshine::agents {
namespace {

struct Field {
  std::string name;
  std::string type;
  std::string other;
  bool required = false;
  bool other_choice = false;
  std::map<std::string, json> choices;
};

bool form_reply(const std::map<std::string, Field>& fields, const json& p, json& content) {
  if (!p.contains("answers") || !p.at("answers").is_array() || p.at("answers").size() != fields.size()) return false;
  std::set<std::string> seen;
  for (const auto& answer : p.at("answers")) {
    auto id = string_field(answer, "questionId");
    if (!fields.contains(id) || !seen.insert(id).second ||
        !answer.contains("optionIds") || !answer.at("optionIds").is_array()) return false;
    const auto& field = fields.at(id);
    json values = json::array();
    std::set<std::string> chosen;
    for (const auto& key : answer.at("optionIds")) {
      if (!key.is_string()) return false;
      auto it = field.choices.find(key.get<std::string>());
      if (it == field.choices.end() || !chosen.insert(it->first).second) return false;
      values.push_back(it->second);
    }
    auto text = string_field(answer, "other");
    if (!trim(text).empty()) {
      if (!field.other.empty()) {
        content[field.other] = text;
        if (field.other_choice) values.push_back("other");
      } else if (field.choices.empty() && field.type != "array") {
        if (field.type == "integer" || field.type == "number") {
          auto numeric = json::parse(text, nullptr, false);
          if (!numeric.is_number() || (field.type == "integer" && !numeric.is_number_integer())) return false;
          values.push_back(numeric);
        } else {
          values.push_back(text);
        }
      } else return false;
    }
    if (values.empty()) {
      if (field.required && trim(text).empty()) return false;
      continue;
    }
    if (field.type == "array") content[field.name] = std::move(values);
    else if (values.size() == 1) content[field.name] = values.front();
    else return false;
  }
  return true;
}

}  // namespace

bool AgentInteraction::ask_form(const json& params, Reply reply) {
  if (string_field(params, "mode", "form") != "form" || !params.contains("requestedSchema")) return false;
  const auto& schema = params.at("requestedSchema");
  if (!schema.is_object() || !schema.contains("properties") || !schema["properties"].is_object()) return false;
  const auto& properties = schema.at("properties");
  auto required = schema.value("required", json::array());
  if (!required.is_array()) return false;
  for (const auto& key : required) {
    if (!key.is_string() || !properties.contains(key.get<std::string>())) return false;
  }
  std::map<std::string, std::string> companions;
  std::set<std::string> folded;
  for (const auto& [name, prop] : properties.items()) {
    if (!prop.contains("oneOf") && !prop.contains("enum") && !prop.contains("items")) continue;
    for (const auto* suffix : {"_other", "__other", "_custom"}) {
      auto other = name + suffix;
      if (properties.contains(other) && string_field(properties.at(other), "type") == "string" &&
          std::find(required.begin(), required.end(), other) == required.end()) {
        companions[name] = other;
        folded.insert(other);
        break;
      }
    }
  }
  json questions = json::array();
  std::map<std::string, Field> fields;
  for (const auto& [name, prop] : properties.items()) {
    if (folded.contains(name)) continue;
    auto type = string_field(prop, "type");
    if (type != "boolean" && type != "string" && type != "integer" && type != "number" && type != "array") return false;
    auto qid = "q" + std::to_string(questions.size() + 1);
    auto& field = fields[qid];
    field.name = name;
    field.type = type;
    field.other = companions[name];
    field.required = std::find(required.begin(), required.end(), name) != required.end();
    auto title = string_field(prop, "title", name);
    auto text = title;
    if (questions.empty() && !string_field(params, "message").empty()) text = string_field(params, "message") + "\n\n" + title;
    if (!string_field(prop, "description").empty()) text += "\n\n" + string_field(prop, "description");
    json options = json::array();
    auto add = [&](const json& value, const std::string& label, const std::string& description = "") {
      auto option = "o" + std::to_string(options.size() + 1);
      field.choices.emplace(option, value);
      options.push_back(prompt_option(option, label, description));
    };
    if (type == "boolean") {
      add(true, "Yes");
      add(false, "No");
    } else {
      auto source = type == "array" ? prop.value("items", json::object()) : prop;
      if (!source.is_object()) return false;
      auto choices = source.value(type == "array" ? "anyOf" : "oneOf", source.value("enum", json::array()));
      if (!choices.is_array() || (type == "array" && choices.empty())) return false;
      for (const auto& item : choices) {
        auto value = item.is_string() ? item.get<std::string>() : string_field(item, "const");
        if (value.empty()) return false;
        if (value == "other" && !field.other.empty()) field.other_choice = true;
        else add(value, string_field(item, "title", value), string_field(item, "description"));
      }
    }
    json question{{"id", qid}, {"question", text}, {"header", title},
                  {"multiSelect", type == "array"}, {"options", options}};
    if (options.empty() || !field.other.empty()) question["freeTextQuestionId"] = qid;
    if (!field.required) question["skippable"] = true;
    questions.push_back(std::move(question));
  }
  if (questions.empty()) return false;
  json body{{"kind", "question"}, {"question", questions[0]["question"]},
            {"options", questions[0]["options"]}, {"questions", questions}};
  ask("form_" + generate_uuid_v4(), body, params, [fields = std::move(fields), reply](const json& answer) {
    if (answer.value("cancelled", false)) return reply({{"action", "cancel"}});
    json content = json::object();
    if (!form_reply(fields, answer, content)) return false;
    return reply({{"action", "accept"}, {"content", content}});
  });
  return true;
}

}  // namespace sunshine::agents
