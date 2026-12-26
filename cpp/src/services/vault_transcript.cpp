#include "services/vault_transcript.hpp"

#include "storage/sqlite_db.hpp"

namespace sunshine::services::vault {

std::string single_line(std::string_view text) {
  std::string result;
  bool space = false;
  for (unsigned char c : text) {
    if (c <= ' ') {
      space = !result.empty();
      continue;
    }
    if (space) result += ' ';
    space = false;
    result += static_cast<char>(c);
  }
  return result;
}

std::string prefix(std::string_view text, size_t bytes) {
  if (text.size() <= bytes) return std::string(text);
  while (bytes && (text[bytes] & 0xc0) == 0x80) --bytes;
  return std::string(text.substr(0, bytes));
}

std::string suffix(std::string_view text, size_t bytes) {
  if (text.size() <= bytes) return std::string(text);
  auto pos = text.size() - bytes;
  while (pos < text.size() && (text[pos] & 0xc0) == 0x80) ++pos;
  return std::string(text.substr(pos));
}

std::string field(const json& object, const char* key) {
  auto it = object.find(key);
  return it != object.end() && it->is_string() ? it->get<std::string>() : "";
}

std::string message_text(const json& content) {
  if (content.is_string()) return content.get<std::string>();
  if (!content.is_array()) return {};
  std::string result;
  for (const auto& block : content) {
    auto type = field(block, "type");
    if (type != "text" && type != "Text" && type != "input_text" && type != "output_text") continue;
    auto text = field(block, "text");
    if (text.empty()) continue;
    if (!result.empty()) result += '\n';
    result += text;
  }
  return result;
}

void Transcript::append(const std::string& role, const std::string& text, bool collect_history) {
  if (text.empty() || (role != "assistant" && role != "user")) return;
  auto display = single_line(prefix(text, 600));
  if (display.empty()) return;
  ++count;
  if (role == "user") {
    if (first_user.empty()) first_user = collect_history ? text : display;
    last_user = display;
  }
  if (preview.size() == 6) preview.erase(preview.begin());
  preview.push_back({{"role", role}, {"text", display}, {"timestamp", nullptr}});
  if (collect_history) {
    handoff += role + ": " + suffix(text, 49152) + "\n";
    if (handoff.size() > 49152 || text.size() > 49152) truncated = true;
    if (handoff.size() > 65536) handoff = suffix(handoff, 49152);
  } else {
    search_text += suffix(text, 32768);
    search_text += '\n';
    if (search_text.size() > 65536) search_text = suffix(search_text, 32768);
  }
}

json Transcript::metadata() const {
  return {{"messages", preview}, {"lastUserPrompt", last_user},
          {"previewMessagesTruncated", count > static_cast<int64_t>(preview.size())}};
}

std::optional<Transcript> journal(sqlite3* db, const std::string& sid, bool collect_history) {
  storage::Stmt rows(db,
      "SELECT j.body_json FROM journal_items j JOIN sessions s ON s.session_id=j.session_id AND s.epoch=j.epoch "
      "WHERE j.session_id=?1 AND j.sequence>COALESCE((SELECT MAX(h.sequence) FROM journal_items h "
      "WHERE h.session_id=s.session_id AND h.epoch=s.epoch AND json_extract(h.body_json,'$.contextClear') IS NOT NULL),0) "
      "ORDER BY j.sequence,j.sequence_index");
  if (!rows) return std::nullopt;
  rows.bind_text(1, sid);
  Transcript result;
  int rc;
  while ((rc = rows.step()) == SQLITE_ROW) {
    const auto body = json::parse(rows.col_text(0), nullptr, false);
    if (!body.is_object() || !body.contains("blocks") || (body.contains("kind") && body["kind"] != "message") ||
        (body.contains("isMeta") && body["isMeta"] == true)) continue;
    result.append(field(body, "role"), message_text(body["blocks"]), collect_history);
  }
  if (rc != SQLITE_DONE) return std::nullopt;
  return result;
}

}  // namespace sunshine::services::vault
