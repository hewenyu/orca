#pragma once

#include "common/json_canon.hpp"

#include <sqlite3.h>

#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace sunshine::services::vault {

struct FileStamp {
  int64_t modified;
  std::string signature;
};

std::optional<FileStamp> stamp(const std::string& path);
std::string rollout_id(const std::string& path);
std::string single_line(std::string_view text);
std::string prefix(std::string_view text, size_t bytes);
std::string suffix(std::string_view text, size_t bytes);
std::string field(const json& object, const char* key);
std::string message_text(const json& content);

struct Transcript {
  std::string cwd;
  std::string branch;
  std::string provider_id;
  std::string source_path;
  std::string title;
  std::string first_user;
  std::string last_user;
  int64_t count = 0;
  bool truncated = false;
  json preview = json::array();
  std::string search_text;
  std::string handoff;

  void append(const std::string& role, const std::string& text, bool collect_history);
  json metadata() const;
};

struct Source {
  FileStamp stamp;
  std::vector<std::vector<std::string>> variants;
  bool managed = false;

  const std::string& path() const { return variants.front().front(); }
};

std::optional<Source> source(const std::string& agent, const std::string& path);
std::string source_id(const std::string& agent, const std::string& path);
bool remove_agy_transcripts(const Source& files, const std::string& sid);
std::optional<Transcript> provider(const Source& files, const std::string& agent, bool full);

std::optional<Transcript> journal(sqlite3* db, const std::string& sid, bool collect_history);

}  // namespace sunshine::services::vault
