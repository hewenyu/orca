#include "agents/message_skills.hpp"

#include "agents/harness_process.hpp"
#include "common/utf_hash.hpp"

#include <set>
#include <string_view>

namespace sunshine::agents {
namespace {

bool follows_space(std::string_view text, size_t at) {
  if (!at) return true;
  auto start = at - 1;
  while (start && (static_cast<unsigned char>(text[start]) & 0xc0) == 0x80) --start;
  const auto units = utf8_to_utf16(text.substr(start, at - start));
  constexpr std::u16string_view spaces =
      u" \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
      u"\u2028\u2029\u202f\u205f\u3000\ufeff";
  return units.size() == 1 && spaces.find(units.front()) != spaces.npos;
}

bool mentions(std::string_view text, const std::string& name, char sigil) {
  auto token = sigil + name;
  constexpr std::string_view word = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_:-";
  for (auto at = text.find(token); at != text.npos; at = text.find(token, at + 1)) {
    auto after = at + token.size();
    if (after != text.size() && word.find(text[after]) != word.npos) continue;
    if (sigil != '/' || follows_space(text, at)) return true;
  }
  return false;
}

}  // namespace

bool valid_skill_refs(const json& skills, bool allow_empty) {
  if (!skills.is_array() || (!allow_empty && skills.empty()) || skills.size() > 16) return false;
  for (const auto& skill : skills) {
    auto name = string_field(skill, "name");
    auto path = string_field(skill, "path");
    if (skill.size() != 2 || name.empty() || path.empty() ||
        utf8_to_utf16(name).size() > 512 || utf8_to_utf16(path).size() > 4096) return false;
  }
  return true;
}

json picked_message_skills(const std::string& text, const json& skills, bool allow_commands) {
  json picked = json::array();
  std::set<std::string> seen;
  for (const auto& skill : skills) {
    auto name = string_field(skill, "name");
    auto path = string_field(skill, "path");
    if (seen.contains(path)) continue;
    if (!mentions(text, name, '$') && !(allow_commands && mentions(text, name, '/'))) continue;
    seen.insert(path);
    picked.push_back(skill);
  }
  return picked;
}

}  // namespace sunshine::agents
