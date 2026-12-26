#pragma once

#include "common/json_canon.hpp"

#include <sqlite3.h>

#include <optional>
#include <string>
#include <string_view>

namespace sunshine::services::vault {

std::string prefix(std::string_view text, size_t bytes);
std::string suffix(std::string_view text, size_t bytes);
std::string field(const json& object, const char* key);
std::string message_text(const json& content);

struct Transcript {
  std::string cwd;
  std::string branch;
  std::string provider_id;
  std::string first_user;
  std::string last_user;
  int64_t count = 0;
  json preview = json::array();
  std::string search_text;
  std::string handoff;

  void append(const std::string& role, const std::string& text, bool collect_history);
  json metadata() const;
};

std::optional<Transcript> journal(sqlite3* db, const std::string& sid, bool collect_history);

}  // namespace sunshine::services::vault
