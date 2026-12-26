#pragma once

#include "common/json_canon.hpp"
#include "storage/sqlite_db.hpp"

#include <string>

namespace sunshine::storage {

// SQLite v3 split-part profile-state.db store with authority marker "sqlite\n".
class ProfileStore {
 public:
  explicit ProfileStore(std::string profile_dir);
  bool open();

  json load_document(const std::string& domain, const json& fallback = json::object());
  bool save_document(const std::string& domain, const json& value);

  // Split-part domains (depth 1: worktreeMeta, depth 2: workspaceSession, etc.)
  json load_parts_document(const std::string& domain, int split_depth);
  bool save_parts_document(const std::string& domain, int split_depth, const json& root);

  const std::string& profile_dir() const { return profile_dir_; }
  const std::string& db_path() const { return db_path_; }
  int64_t revision() const;

 private:
  std::string profile_dir_;
  std::string db_path_;
  SqliteDb db_;
};

}  // namespace sunshine::storage
