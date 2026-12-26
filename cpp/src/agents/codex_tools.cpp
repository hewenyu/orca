#include "agents/tool_journal.hpp"

#include "agents/harness_process.hpp"

#include <optional>

namespace sunshine::agents {
namespace {

std::string command_name(const json& item, json& input) {
  if (!item.contains("commandActions") || !item["commandActions"].is_array()) return "shell";
  std::string name;
  json fields = json::object();
  for (const auto& action : item["commandActions"]) {
    auto type = string_field(action, "type");
    if (type != "read" && type != "search" && type != "listFiles") continue;
    if (!name.empty() && type != name) return "shell";
    auto keep = [&](const char* source, const char* dest) {
      auto it = action.find(source);
      if (it == action.end() || !it->is_string()) fields.erase(dest);
      else if (name.empty()) fields[dest] = *it;
      else if (fields.contains(dest) && fields[dest] != *it) fields.erase(dest);
    };
    keep("path", type == "read" ? "path" : "directory");
    if (type == "search") keep("query", "query");
    name = type;
  }
  input.update(fields);
  return name.empty() ? "shell" : name == "listFiles" ? "list" : name;
}

void execution_info(json& body, const json& item) {
  auto code = item.find("exitCode");
  if (code != item.end() && code->is_number_integer()) body["exitCode"] = *code;
  auto duration = item.find("durationMs");
  if (duration == item.end() || duration->is_null()) duration = item.find("duration_ms");
  if (duration != item.end() && duration->is_number() && *duration >= 0) body["durationMs"] = *duration;
}

std::optional<std::string> content_text(const json& parts, bool dynamic) {
  if (!dynamic && parts.is_string() && parts != "") return parts.get<std::string>();
  if (!parts.is_array()) return std::nullopt;
  std::optional<std::string> result;
  for (const auto& part : parts) {
    auto text = string_field(part, "text");
    if (dynamic) {
      auto type = string_field(part, "type");
      if (type == "inputImage") text = "[image]";
      else if (type == "inputAudio") text = "[audio]";
      else if (!part.contains("text") || !part["text"].is_string()) continue;
    } else {
      if (part.is_string()) text = part.get<std::string>();
      if (text.empty()) continue;
    }
    if (result) *result += '\n';
    else result.emplace();
    *result += text;
  }
  return result;
}

void external_tool(json& body, const json& item, bool dynamic) {
  const auto scope = dynamic ? string_field(item, "namespace", "dynamic") : string_field(item, "server");
  const auto name = string_field(item, "tool");
  if (name.empty()) body["name"] = dynamic ? "dynamic" : "mcp";
  else body["name"] = scope.empty() ? name : scope + "/" + name;
  if (!dynamic && !scope.empty() && !name.empty()) body["mcpIdentity"] = {{"server", scope}, {"tool", name}};
  auto input = item.value("arguments", json(nullptr));
  if (!input.is_null() && !input.is_object()) input = {{"arguments", std::move(input)}};
  else if (input.empty()) input = nullptr;
  body["input"] = std::move(input);
  std::optional<std::string> text;
  if (dynamic) {
    execution_info(body, item);
    if (item.contains("contentItems")) text = content_text(item["contentItems"], true);
  } else {
    if (item.contains("error") && item["error"].contains("message") && item["error"]["message"].is_string()) {
      body["state"] = "failed";
      text = string_field(item["error"], "message");
    } else if (item.contains("result") && item["result"].contains("content")) {
      text = content_text(item["result"]["content"], false);
    }
  }
  if (text) body["output"] = tool_payload(std::move(*text));
}

}  // namespace

json codex_tool_body(const json& item, const json& previous, bool done) {
  auto type = string_field(item, "type");
  auto status = string_field(item, "status");
  auto code = item.find("exitCode");
  const bool failed = (code != item.end() && code->is_number() && *code != 0) ||
                      (!status.empty() && status != "completed" && status != "inProgress");
  json body{{"kind", "tool-call"}, {"callId", string_field(item, "id")},
            {"state", failed ? "failed" : done || status == "completed" ? "completed" : "running"}};
  if (type == "commandExecution") {
    auto input = previous.value("input", json::object());
    if (!input.is_object()) input = json::object();
    for (auto field : {"command", "cwd"}) {
      if (item.contains(field)) input[field] = item[field];
      else if (!input.contains(field)) input[field] = nullptr;
    }
    body["name"] = item.contains("commandActions") ? command_name(item, input) : string_field(previous, "name", "shell");
    body["input"] = std::move(input);
    execution_info(body, item);
    for (auto field : {"aggregatedOutput", "aggregated_output"}) {
      if (item.contains(field) && item[field].is_string() && item[field] != "") {
        body["output"] = tool_payload(item[field].get<std::string>());
        break;
      }
    }
    if (!body.contains("output") && previous.contains("output")) body["output"] = previous["output"];
  } else if (type == "fileChange") {
    body["name"] = "apply_patch";
    body["input"] = {{"changes", item.value("changes", json(nullptr))}};
    if (body["state"] == "completed") {
      if (auto diff = codex_file_diff(body["input"]["changes"]); !diff.is_null()) return diff;
    }
  } else {
    external_tool(body, item, type == "dynamicToolCall");
  }
  return body;
}

}  // namespace sunshine::agents
