#include "pty/program_status.hpp"

#include <cstdio>

namespace sunshine::pty {
namespace {

std::string agent_type(const std::string& app) {
  static const std::map<std::string, std::string> aliases = {
      {"claude-code", "claude"}, {"dsh-tui", "dsh"}, {"grok-build", "grok"}, {"kimi-code", "kimi"},
      {"kiro-cli", "kiro"}, {"mcode", "minimax-code"}, {"qodercli", "qoder"}, {"qoderclicn", "qoder-cn"}};
  auto it = aliases.find(app);
  return it == aliases.end() ? app : it->second;
}

// Same display filter and UTF-16 limit as shared/program-status/facet.ts.
// The parser has already checked for single-line UTF-8 and rejected C0/C1.
std::string display_text(const std::string& utf8) {
  std::string result;
  size_t units = 0, last = 0;
  for (size_t i = 0; i < utf8.size();) {
    size_t start = i;
    unsigned cp = static_cast<unsigned char>(utf8[i++]);
    if (cp >= 0xc0) {
      int extra = cp < 0xe0 ? 1 : cp < 0xf0 ? 2 : 3;
      cp &= 0x7f >> (extra + 1);
      while (extra-- && i < utf8.size()) cp = (cp << 6) | (utf8[i++] & 63);
    }
    if ((cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) ||
        (cp >= 0x2060 && cp <= 0x2069) || cp == 0xfeff || (result.empty() && cp == ' ')) continue;
    units += cp > 0xffff ? 2 : 1;
    if (units <= 399) last = result.size() + i - start;
    result.append(utf8, start, i - start);
    if (units > 400 && cp != ' ') return result.substr(0, last) + "…";
  }
  return trim(result);
}

std::string child_id(const std::string& id) {
  if (id.size() <= 64) return id;
  uint32_t hash = 0x811c9dc5;
  for (unsigned char c : id) hash = (hash ^ c) * 0x01000193;
  char prefix[10];
  std::snprintf(prefix, sizeof(prefix), "%08x~", hash);
  return prefix + id.substr(id.size() - 55);
}

std::string row_state(const json& report) {
  if (report["state"] != "blocked") return report.value("state", "");
  auto kind = report.value("kind", "");
  return kind == "permission" || kind == "question" ? "waiting" : "blocked";
}
}  // namespace

std::string ProgramStatus::resolve_agent(std::string key) const {
  while (true) {
    auto it = records_.find(key);
    if (it != records_.end() && it->second.fields.contains("app")) {
      return agent_type(it->second.fields.value("app", ""));
    }
    if (key.empty()) return {};
    auto slash = key.rfind('/');
    key.resize(slash == key.npos ? 0 : slash);
  }
}

std::optional<json> ProgramStatus::apply(const json& report, int64_t now) {
  const bool prompt = report["state"] == "prompt";
  const auto key = report.contains("id") && report["id"].is_string() ? report.value("id", "") : "";
  if (report["state"] == "clear" || prompt) {
    for (auto it = records_.begin(); it != records_.end();) {
      const auto& state = it->second.fields.at("state");
      if (prompt ? state != "done" && state != "error"
                 : key.empty() || key == it->first || it->first.starts_with(key + "/")) {
        order_.erase(it->second.position);
        it = records_.erase(it);
      } else {
        ++it;
      }
    }
  } else {
    auto started = now;
    if (auto old = records_.find(key); old != records_.end()) {
      auto& entry = old->second;
      if (entry.fields["state"] != "done" && entry.fields["state"] != "error") started = entry.started_at;
      order_.erase(entry.position);
      records_.erase(old);
    }
    if (order_.size() >= 256) {
      records_.erase(order_.front());
      order_.pop_front();
    }
    records_.emplace(key, Record{report, started, order_.insert(order_.end(), key)});
  }
  auto row = project(now);
  ended_ = prompt;
  if (row == previous_) return std::nullopt;
  previous_ = row;
  return row;
}

json ProgramStatus::project(int64_t now) {
  if (!records_.contains("")) return nullptr;
  const auto& root = records_.at("").fields;
  auto agent = resolve_agent("");
  auto state = row_state(root);
  auto msg = display_text(root.value("msg", ""));
  json main = {{"state", state}, {"stateStartedAt", now}};
  json row = {{"prompt", ""}};
  if (!agent.empty()) row["agentType"] = agent;
  if (state == "done" || state == "error") {
    main["state"] = "done";
    main["outcome"] = state == "done" ? "success" : "failure";
  } else if (state == "idle") {
    main["state"] = "done";
    if (!ended_ && previous_.is_object() && previous_["mainAgent"].contains("outcome")) {
      main["outcome"] = previous_["mainAgent"]["outcome"];
    } else if (agent != "opencode" || ended_ || !previous_.is_object() ||
               previous_.value("sessionBoundary", false)) {
      row["sessionBoundary"] = true;
    }
  }
  if (!ended_ && previous_.is_object()) {
    const auto& prior = previous_["mainAgent"];
    if (prior["state"] == main["state"] && prior.value("outcome", "") == main.value("outcome", "")) {
      main["stateStartedAt"] = prior["stateStartedAt"];
    }
  }
  json facet = {{"state", root["state"]}};
  for (auto field : {"kind", "progress"}) if (root.contains(field)) facet[field] = root[field];
  if (!msg.empty()) {
    facet["message"] = msg;
    if (!row.contains("sessionBoundary")) {
      row[main["state"] == "done" ? "lastAssistantMessage" : "toolInput"] = msg;
    }
  }
  row["state"] = main["state"];
  row["mainAgent"] = main;
  row["programStatus"] = facet;
  bool waiting = false, working = false;
  for (const auto& id : order_) {
    if (id.empty() || agent == "opencode") continue;
    auto& child = records_.at(id);
    auto activity = row_state(child.fields);
    if (activity == "done" || activity == "error") continue;
    working |= activity == "working";
    waiting |= activity == "waiting";
    json item = {{"id", child_id(id)}, {"state", activity}, {"startedAt", child.started_at}};
    auto type = resolve_agent(id);
    if (!type.empty()) item["agentType"] = type;
    auto text = display_text(child.fields.value("title", ""));
    if (text.empty()) text = display_text(child.fields.value("msg", ""));
    if (!text.empty()) item["description"] = text;
    row["subagents"].push_back(std::move(item));
  }
  if (main["state"] == "done" && !row.contains("sessionBoundary") && (waiting || working)) {
    row["state"] = waiting ? "waiting" : "working";
    row["turnCompletedAt"] = main["stateStartedAt"];
  }
  return row;
}
}  // namespace sunshine::pty
