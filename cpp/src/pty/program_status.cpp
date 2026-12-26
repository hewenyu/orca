#include "pty/program_status.hpp"

#include "common/utf_hash.hpp"
#include "crypto/crypto.hpp"

#include <algorithm>
#include <charconv>

namespace sunshine::pty {
namespace {
constexpr std::string_view kLetters = "abcdefghijklmnopqrstuvwxyz";
constexpr std::string_view kBase64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
constexpr std::string_view kIdentifier = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.+-";
constexpr std::string_view kValue = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.,+/=-";

bool valid_id(std::string_view id) {
  if (id.size() > 128) return false;
  for (int i = 0; i < 8; ++i) {
    size_t end = id.find('/');
    auto name = id.substr(0, end);
    if (name.empty() || name.size() > 32 || name.find_first_not_of(kIdentifier) != name.npos) return false;
    if (end == id.npos) return true;
    id.remove_prefix(end + 1);
  }
  return false;
}

std::optional<std::string> decode_text(std::string_view encoded, size_t limit) {
  auto start = encoded.find_first_not_of(kBase64);
  if (start != encoded.npos && encoded.substr(start) != "=" && encoded.substr(start) != "==") {
    return std::nullopt;
  }
  std::string data(encoded.substr(0, start));
  if (data.empty()) return data;
  if (data.size() % 4 == 1) return std::nullopt;
  data.append((4 - data.size() % 4) % 4, '=');
  auto raw = crypto::base64_decode(data);
  if (!raw || raw->size() > limit) return std::nullopt;
  std::string text(raw->begin(), raw->end());
  if (!is_valid_utf8(text)) return std::nullopt;
  if (text.starts_with("\xef\xbb\xbf")) text.erase(0, 3);
  for (auto unit : utf8_to_utf16(text)) {
    if (unit < 32 || (unit >= 127 && unit <= 159)) return std::nullopt;
  }
  return text;
}
}  // namespace

// Mirrors shared/program-status/protocol.ts. Validate each occurrence before
// deciding if a pair is ignorable. A malformed child id must never address the root.
std::optional<json> parse_program_status(std::string_view body) {
  if (body.size() > 4087) return std::nullopt;
  std::map<std::string, std::string> values;
  while (!body.empty()) {
    const auto end = body.find(':');
    const auto pair = body.substr(0, end);
    body.remove_prefix(end == body.npos ? body.size() : end + 1);
    const auto equal = pair.find('=');
    if (equal == pair.npos) continue;
    auto key = trim(pair.substr(0, equal));
    auto value = trim(pair.substr(equal + 1));
    if (key.size() > 16 || (key == "app" && value.size() > 32) ||
        (key == "msg" && value.size() > 2732) || (key == "title" && value.size() > 256) ||
        (key == "id" && !valid_id(value))) return std::nullopt;
    if (key.empty() || key.find_first_not_of(kLetters) != key.npos ||
        value.find_first_not_of(kValue) != value.npos) continue;
    if (key == "msg" || key == "title") {
      auto text = decode_text(value, key == "msg" ? 2048 : 192);
      if (!text) return std::nullopt;
      value = std::move(*text);
    }
    values[key] = std::move(value);
  }

  const auto& state = values["state"];
  if (state != "idle" && state != "working" && state != "blocked" && state != "done" &&
      state != "error" && state != "clear") return std::nullopt;
  json report = {{"id", nullptr}, {"state", state}};
  for (auto key : {"id", "msg", "title"}) {
    if (!values[key].empty()) report[key] = values[key];
  }
  const auto& app = values["app"];
  if (!app.empty() && app.find_first_not_of(kIdentifier) == app.npos) report["app"] = app;
  const auto& kind = values["kind"];
  if (state == "blocked" && (kind == "permission" || kind == "question" || kind == "auth")) {
    report["kind"] = kind;
  }
  const auto& digits = values["progress"];
  if ((state == "working" || state == "blocked") && !digits.empty() &&
      digits.find_first_not_of("0123456789") == digits.npos) {
    unsigned progress = 0;
    auto result = std::from_chars(digits.data(), digits.data() + digits.size(), progress);
    if (result.ec == std::errc{} && progress <= 100) report["progress"] = progress;
  }
  return report;
}
}  // namespace sunshine::pty
