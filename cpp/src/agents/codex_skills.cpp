#include "agents/codex_skills.hpp"

#include "services/skills_service.hpp"

#include <algorithm>
#include <set>
#include <string_view>

namespace sunshine::agents {
namespace {

json skill_rows(const json& entries, bool folders = false) {
  json rows = json::array();
  std::set<std::string> paths;
  size_t bytes = 0;
  for (const auto& entry : entries) {
    if (entry.contains("enabled") && entry["enabled"] == false) continue;
    auto name = string_field(entry, "name");
    auto path = string_field(entry, folders ? "skillFilePath" : "path");
    if (name.empty() || name.size() > 512 || !path.starts_with('/') || path.size() > 4096 ||
        path.find('\0') != std::string::npos || !paths.insert(path).second) continue;
    json row{{"kind", "skill"}, {"name", std::move(name)}, {"path", std::move(path)}};
    std::string description;
    if (entry.contains("interface")) description = string_field(entry["interface"], "shortDescription");
    if (description.empty()) description = string_field(entry, "shortDescription");
    if (description.empty()) description = string_field(entry, "description");
    if (!description.empty() && description.size() <= 4096) row["description"] = std::move(description);
    bytes += row.dump().size() + 1;
    if (bytes >= 1024 * 1024 || rows.size() >= 2048) break;
    rows.push_back(std::move(row));
  }
  return rows;
}

bool mentions_skill(std::string_view text, const std::string& name) {
  auto token = "$" + name;
  constexpr std::string_view word = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_:-";
  for (auto at = text.find(token); at != text.npos; at = text.find(token, at + 1)) {
    auto after = at + token.size();
    if (after == text.size() || word.find(text[after]) == word.npos) return true;
  }
  return false;
}

}  // namespace

json fetch_codex_skills(HarnessProcess& process, const std::string& cwd, const std::string& home,
                        bool reload, const std::atomic<bool>* cancel) {
  json params{{"cwds", json::array({cwd})}};
  if (reload) params["forceReload"] = true;
  json answer;
  std::string error;
  int code = 0;
  if (!process.call(rpc_message(process.next_id(), "skills/list", params), answer, error, 4000, cancel, &code)) {
    // Only older servers without this method need a directory scan. In particular an
    // empty or disabled list from a supported server must never expose hidden skills.
    if (code == -32601 || (code == -32600 && error.find("unknown variant `skills/list`") != error.npos)) {
      return skill_rows(services::SkillsService::codex_folders(cwd, home), true);
    }
    return nullptr;
  }
  if (!answer.contains("data") || !answer["data"].is_array()) return nullptr;
  const auto& entries = answer["data"];
  auto found = std::find_if(entries.begin(), entries.end(), [&](const json& row) {
    return string_field(row, "cwd") == cwd;
  });
  if (found == entries.end() && entries.size() == 1 && !entries.front().contains("cwd")) found = entries.begin();
  if (found == entries.end() || !found->contains("skills") || !found->at("skills").is_array()) return nullptr;
  return skill_rows(found->at("skills"));
}

json CodexSkills::read(HarnessProcess& process, const std::string& cwd, const std::atomic<bool>* cancel) {
  using namespace std::chrono_literals;
  using Clock = std::chrono::steady_clock;
  std::lock_guard lock(mu_);
  auto reload = dirty_.exchange(false);
  if (!reload && Clock::now() < expires_) return rows_;
  auto rows = fetch_codex_skills(process, cwd, home, reload, cancel);
  if (cancel && cancel->load()) {
    if (reload) dirty_ = true;
    return json::array();
  }
  expires_ = Clock::now() + (rows.is_array() ? 15s : 3s);
  rows_ = rows.is_array() ? std::move(rows) : json::array();
  return rows_;
}

void append_codex_skills(json& input, const json& body, const json& available) {
  if (!body.contains("skills") || !body["skills"].is_array() || body["skills"].size() > 16) return;
  std::string text;
  for (const auto& block : input) {
    if (string_field(block, "type") == "text") text += string_field(block, "text") + "\n";
  }
  std::set<std::string> sent;
  for (const auto& pick : body["skills"]) {
    auto name = string_field(pick, "name");
    auto path = string_field(pick, "path");
    if (name.empty() || name.size() > 512 || path.empty() || sent.contains(path) || !mentions_skill(text, name)) continue;
    if (std::none_of(available.begin(), available.end(), [&](const json& row) {
          return row.at("name") == name && row.at("path") == path;
        })) continue;
    sent.insert(path);
    input.push_back({{"type", "skill"}, {"name", std::move(name)}, {"path", std::move(path)}});
  }
}

}  // namespace sunshine::agents
