#include "agents/tool_journal.hpp"

#include "agents/harness_process.hpp"
#include "common/utf_hash.hpp"

namespace sunshine::agents {
namespace {

struct Change {
  std::string path;
  std::string diff;
  std::string type;
  std::string destination;

  bool whole_file() const { return type == "add" || type == "delete"; }
};

std::string whole_hunk(const Change& change) {
  auto added = change.type == "add";
  const auto& diff = change.diff;
  size_t lines = 0;
  std::string body;
  for (size_t start = 0; start < diff.size();) {
    auto end = diff.find('\n', start);
    body += added ? '+' : '-';
    ++lines;
    if (end == std::string::npos) {
      body.append(diff, start);
      body += "\n\\ No newline at end of file";
      break;
    }
    body.append(diff, start, end - start + 1);
    start = end + 1;
  }
  if (body.ends_with('\n')) body.pop_back();
  if (body.ends_with('\r')) body.pop_back();
  auto span = "1," + std::to_string(lines);
  return "@@ -" + (added ? "0,0" : span) + " +" + (added ? span : "0,0") + " @@\n" + body;
}

bool header_path(const std::string& path) {
  return !path.empty() && path.find_first_of("\r\n\t") == std::string::npos && trim(path) == path;
}

std::string patch(const std::vector<Change>& changes) {
  if (changes.size() == 1 && !changes.front().whole_file()) return changes.front().diff;
  std::string raw;
  bool safe = true;
  for (const auto& change : changes) {
    if (!raw.empty()) raw += '\n';
    raw += change.diff;
    safe &= header_path(change.path) && header_path(change.destination);
  }
  if (!safe || utf8_to_utf16(raw).size() - (changes.size() - 1) > kToolPreviewBytes) return raw;
  std::string result;
  for (const auto& change : changes) {
    auto old_path = change.type == "add" ? "/dev/null" : "a/" + change.path;
    auto new_path = change.type == "delete" ? "/dev/null" : "b/" + change.destination;
    if (!result.empty()) result += '\n';
    result += "diff --git a/" + change.path + " b/" + change.destination;
    result += "\n--- " + old_path + "\n+++ " + new_path;
    if (change.whole_file()) {
      result += "\n" + whole_hunk(change);
    } else {
      auto diff = change.diff;
      auto marker = diff.rfind("\nMoved to: ");
      if (marker != std::string::npos && marker + 11 < diff.size() && diff.find('\n', marker + 1) == std::string::npos) {
        diff.resize(marker);
      } else if (diff.starts_with("Moved to: ") && diff.size() > 10 && diff.find('\n') == std::string::npos) {
        diff.clear();
      }
      while (diff.ends_with('\n')) diff.pop_back();
      if (!diff.empty()) result += "\n" + diff;
    }
  }
  return result;
}

}  // namespace

json codex_file_diff(const json& entries) {
  if (!entries.is_array()) return nullptr;
  std::vector<Change> changes;
  json paths = json::array();
  for (const auto& entry : entries) {
    auto path = string_field(entry, "path");
    auto diff = string_field(entry, "diff");
    if (path.empty() || diff.empty()) continue;
    auto kind = entry.value("kind", json::object());
    auto type = string_field(kind, "type");
    auto destination = type == "delete" ? path : string_field(kind, "move_path", path);
    paths.push_back(path);
    changes.push_back({std::move(path), std::move(diff), std::move(type), std::move(destination)});
  }
  if (changes.empty()) return nullptr;
  auto name = changes.size() == 1 ? changes.front().path : std::to_string(changes.size()) + " files";
  json body{{"kind", "diff"}, {"path", name}, {"patch", tool_payload(patch(changes))}};
  if (changes.size() > 1) body["paths"] = std::move(paths);
  return body;
}

}  // namespace sunshine::agents
