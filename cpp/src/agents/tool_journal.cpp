#include "agents/tool_journal.hpp"

#include "agents/harness_process.hpp"
#include "crypto/crypto.hpp"

#include <optional>

namespace sunshine::agents {
namespace {

bool clip(json& payload, size_t limit) {
  auto it = payload.find("head");
  if (it == payload.end() || !it->is_string()) return false;
  auto& head = it->get_ref<std::string&>();
  if (head.size() <= limit) return false;
  while (limit && (static_cast<unsigned char>(head[limit]) & 0xc0) == 0x80) --limit;
  head.resize(limit);
  payload["truncated"] = true;
  return true;
}

void add_text(std::optional<std::string>& output, const json& text) {
  if (!text.is_string()) return;
  if (output) *output += '\n';
  else output.emplace();
  *output += text.get_ref<const std::string&>();
}

std::optional<std::string> acp_output(const json& update) {
  std::optional<std::string> text;
  if (update.contains("content") && update["content"].is_array()) {
    for (const auto& block : update["content"]) {
      if (string_field(block, "type") != "content" || !block.contains("content")) continue;
      const auto& part = block["content"];
      if (string_field(part, "type") == "text" && part.contains("text")) add_text(text, part["text"]);
    }
  }
  if (text || !update.contains("rawOutput")) return text;
  const auto& raw = update["rawOutput"];
  if (raw.is_string()) return raw.get<std::string>();
  for (auto name : {"stdout", "stderr"}) {
    if (raw.contains(name)) add_text(text, raw[name]);
  }
  if (text) return text;
  return raw.dump();
}

}  // namespace

json tool_payload(std::string text) {
  auto digest = crypto::sha256_hex(text);
  auto size = text.size();
  return {{"byteLength", size}, {"digest", std::move(digest)}, {"truncated", false}, {"head", std::move(text)}};
}

void limit_running_output(json& body) {
  if (body.contains("output")) clip(body["output"], kToolPreviewBytes);
}

void limit_tool_details(json& item, size_t limit) {
  if (!item.contains("body") || !item["body"].is_object()) return;
  auto& body = item["body"];
  const auto kind = body.value("kind", "");
  if (kind != "diff" && kind != "tool-call") return;
  const auto key = kind == "diff" ? "patch" : "output";
  if (body.contains(key) && clip(body[key], limit)) item["shortened"] = true;
  if (!body.contains("input")) return;
  auto encoded = body["input"].dump();
  if (encoded.size() <= limit) return;
  body["input"] = tool_payload(std::move(encoded));
  clip(body["input"], limit);
  item["shortened"] = true;
}

json claude_result(const json& block) {
  if (!block.contains("content")) return tool_payload("");
  const auto& content = block["content"];
  if (content.is_string()) return tool_payload(content.get<std::string>());
  if (!content.is_array()) return tool_payload(content.dump());
  std::optional<std::string> text;
  for (const auto& part : content) {
    if (part.is_string()) add_text(text, part);
    else if (string_field(part, "type") == "text" && part.contains("text")) add_text(text, part["text"]);
  }
  return tool_payload(text.value_or(""));
}

void update_acp_tool(json& body, const json& update) {
  body["kind"] = "tool-call";
  body["callId"] = update.at("toolCallId");
  auto fallback = string_field(update, "title", string_field(update, "kind", "tool"));
  body["name"] = string_field(update, "name", string_field(body, "name", fallback));
  auto status = string_field(update, "status");
  if (status == "completed" || status == "failed") body["state"] = status;
  else if (status == "pending" || status == "in_progress" || !body.contains("state")) body["state"] = "running";
  if (update.contains("rawInput")) body["input"] = update["rawInput"];
  if (!body.contains("input")) body["input"] = nullptr;
  if (update.contains("rawOutput")) {
    const auto& raw = update["rawOutput"];
    if (raw.contains("exitCode") && raw["exitCode"].is_number_integer()) body["exitCode"] = raw["exitCode"];
  }
  if (auto text = acp_output(update)) body["output"] = tool_payload(std::move(*text));
}

}  // namespace sunshine::agents
