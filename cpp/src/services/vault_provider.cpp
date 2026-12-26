#include "services/vault_transcript.hpp"
#include "services/vault_agy.hpp"
#include "services/vault_claude.hpp"
#include "common/fs_atomic.hpp"

#include <zstd.h>

#include <algorithm>
#include <array>
#include <cctype>
#include <fstream>
#include <memory>
#include <vector>

namespace sunshine::services::vault {
namespace {

std::string element(const std::string& text, const std::string& tag) {
  auto begin = text.find("<" + tag + ">");
  if (begin == std::string::npos) return {};
  begin += tag.size() + 2;
  auto end = text.find("</" + tag + ">", begin);
  return end == std::string::npos ? "" : trim(text.substr(begin, end - begin));
}

std::string user_text(std::string text) {
  text = trim(text);
  while (text.starts_with("<orca_context>")) {
    auto pos = text.find("</orca_context>");
    if (pos == std::string::npos) break;
    text = trim(text.substr(pos + 15));
  }
  if (text == "[Orca: workspace context updated for this session]" ||
      text.starts_with("<local-command-stdout>") || text.starts_with("<local-command-caveat>")) return {};
  if (text.starts_with("<command-name>")) {
    auto name = element(text, "command-name");
    if (!name.empty()) return trim(name + " " + element(text, "command-args"));
  }
  return text;
}

std::string codex_request(std::string text, bool initial) {
  text = trim(text);
  if (text.starts_with("<codex_internal_context") || text.starts_with("# AGENTS.md instructions for ") ||
      (initial && (text.starts_with("<environment_context>") || text.starts_with("<permissions instructions>")))) return {};
  if (text.starts_with("# Context from my IDE setup:") || text.starts_with("# Files mentioned by the user:") ||
      text.starts_with("# Chrome tabs:") || text.starts_with("<page-comment-context>")) {
    for (const std::string tag : {"\n## My request for Codex:", "\n## My request:"}) {
      auto pos = text.rfind(tag);
      if (pos != std::string::npos) {
        auto request = trim(text.substr(pos + tag.size()));
        if (!request.empty()) return request;
      }
    }
  }
  return text;
}

class Parser {
 public:
  Parser(std::string agent, bool full, const std::string& path) : agent_(std::move(agent)), full_(full) {
    if (agent_ == "claude") claude_.bucket = fs::base_name(fs::parent_dir(path));
  }

  void line(std::string_view line) {
    auto obj = json::parse(line, nullptr, false);
    if (!obj.is_object()) return;
    const auto type = field(obj, "type");
    if (agent_ == "codex") {
      if (obj.contains("payload") && obj["payload"].is_object()) codex(type, obj["payload"]);
      return;
    }
    if (agent_ == "claude") {
      claude_.observe(obj, type, data);
      if ((type != "user" && type != "assistant") || !obj.contains("message") ||
          (obj.contains("isMeta") && obj["isMeta"] == true) || (obj.contains("isSidechain") && obj["isSidechain"] == true)) return;
      auto& msg = obj["message"];
      if (!msg.contains("content")) return;
      auto content = message_text(msg["content"]);
      if (type == "assistant" && claude_placeholder(obj, msg, content)) return;
      add(type, std::move(content));
    } else if (agent_ == "antigravity") {
      if (data.cwd.empty()) data.cwd = field(obj, "cwd");
      if (data.branch.empty()) data.branch = field(obj, "gitBranch");
      auto text = field(obj, "content");
      const auto source = field(obj, "source");
      if ((type == "USER_INPUT" || type == "REQUEST") && (source == "USER_EXPLICIT" || source == "USER")) {
        add("user", agy_request(text));
      } else if (type == "PLANNER_RESPONSE" && source == "MODEL") {
        add("assistant", agy_reply(trim(text)));
      }
    }
  }

  Transcript data;

 private:
  void add(const std::string& role, std::string text, bool legacy = false) {
    if (role != "user" && role != "assistant") return;
    if (role == "user") {
      if (agent_ == "codex") text = codex_request(text, initial_);
      if (agent_ != "antigravity") text = user_text(std::move(text));
    }
    if (text.empty()) return;
    if (agent_ == "codex") {
      initial_ = false;
      if (legacy != last_event_ && role == last_role_ && text == last_text_) {
        last_role_.clear();
        return;
      }
      last_role_ = role;
      last_text_ = text;
      last_event_ = legacy;
    }
    data.append(role, text, full_);
  }

  void codex(const std::string& type, const json& payload) {
    auto kind = field(payload, "type");
    if (type == "session_meta" && !metadata_) {
      metadata_ = true;
      paginated_ = field(payload, "history_mode") == "paginated";
      data.provider_id = field(payload, "id");
      data.cwd = field(payload, "cwd");
      data.title = field(payload, "title");
      if (payload.contains("git")) data.branch = field(payload["git"], "branch");
    } else if (type == "turn_context" || (type == "event_msg" && kind == "thread_settings_applied" &&
               (field(payload, "thread_id").empty() || field(payload, "thread_id") == data.provider_id))) {
      auto cwd = field(payload, "cwd");
      if (!cwd.empty()) data.cwd = cwd;
      initial_ = false;
    } else if (type == "response_item" && kind == "message" && !paginated_ && payload.contains("content")) {
      add(field(payload, "role"), message_text(payload["content"]));
    } else if (type == "event_msg" && kind == "item_completed" && payload.contains("item")) {
      auto& item = payload["item"];
      auto tag = field(item, "type");
      bool user = tag == "UserMessage" || tag == "user_message";
      if (!user && tag != "AgentMessage" && tag != "agent_message") return;
      auto text = item.contains("content") ? message_text(item["content"]) : field(item, "text");
      add(user ? "user" : "assistant", std::move(text));
    } else if (type == "event_msg" && (kind == "user_message" || kind == "agent_message")) {
      add(kind == "user_message" ? "user" : "assistant", field(payload, "message"), true);
    }
  }

  std::string agent_;
  bool full_;
  ClaudeSession claude_;
  bool metadata_ = false;
  bool paginated_ = false;
  bool initial_ = true;
  bool last_event_ = false;
  std::string last_role_;
  std::string last_text_;
};

bool parse_file(const std::string& path, Parser& parser) {
  std::ifstream input(path, std::ios::binary);
  if (!input) return false;
  std::string pending;
  bool oversized = false;
  auto consume = [&](std::string_view chunk) {
    while (!chunk.empty()) {
      const auto end = chunk.find('\n');
      auto part = chunk.substr(0, end);
      if (pending.size() + part.size() > 4 * 1024 * 1024) oversized = true;
      if (!oversized) pending.append(part);
      if (end == std::string_view::npos) break;
      if (!oversized && !pending.empty()) parser.line(pending);
      pending.clear();
      oversized = false;
      chunk.remove_prefix(end + 1);
    }
  };
  using Stream = std::unique_ptr<ZSTD_DStream, decltype(&ZSTD_freeDStream)>;
  Stream stream(nullptr, ZSTD_freeDStream);
  std::vector<char> output;
  size_t remaining = 0;
  if (path.ends_with(".zst")) {
    stream.reset(ZSTD_createDStream());
    if (!stream || ZSTD_isError(ZSTD_initDStream(stream.get()))) return false;
    output.resize(ZSTD_DStreamOutSize());
  }
  std::array<char, 65536> buffer;
  while (input.read(buffer.data(), buffer.size()) || input.gcount()) {
    auto size = static_cast<size_t>(input.gcount());
    if (!stream) {
      consume({buffer.data(), size});
      continue;
    }
    ZSTD_inBuffer in{buffer.data(), size, 0};
    while (in.pos < in.size) {
      ZSTD_outBuffer out{output.data(), output.size(), 0};
      remaining = ZSTD_decompressStream(stream.get(), &out, &in);
      if (ZSTD_isError(remaining)) return false;
      consume({output.data(), out.pos});
    }
  }
  if (input.bad() || remaining != 0) return false;
  if (!oversized && !pending.empty()) parser.line(pending);
  return true;
}

}  // namespace

std::string rollout_id(const std::string& path) {
  const auto name = std::string_view(path).substr(path.find_last_of('/') + 1);
  if (!name.starts_with("rollout-")) return {};
  for (size_t begin = 8; begin + 36 <= name.size(); ++begin) {
    if (name[begin - 1] != '-') continue;
    auto id = name.substr(begin, 36);
    bool valid = true;
    for (size_t i = 0; i < id.size() && valid; ++i) {
      const bool dash = i == 8 || i == 13 || i == 18 || i == 23;
      valid = dash ? id[i] == '-' : std::isxdigit(static_cast<unsigned char>(id[i]));
    }
    if (valid) return std::string(id);
  }
  return {};
}

std::optional<Transcript> provider(const Source& files, const std::string& agent, bool full) {
  for (const auto& variant : files.variants) {
    Parser parser(agent, full, variant.front());
    bool valid = true;
    for (const auto& path : variant) {
      if (!parse_file(path, parser)) {
        valid = false;
        break;
      }
    }
    if (valid && parser.data.count) {
      parser.data.source_path = variant.front();
      return std::move(parser.data);
    }
  }
  return std::nullopt;
}

}  // namespace sunshine::services::vault
