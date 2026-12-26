#pragma once

#include "common/json_canon.hpp"

#include <list>
#include <map>
#include <mutex>
#include <string>

namespace sunshine::services {

class TrashService {
 public:
  json file_operation(const json& params);
  json open_in_file_manager(const json& params);
  json open_in_external_editor(const json& params);

 private:
  struct TrashRecord {
    std::string token;
    std::string root_path;
    std::string original_path;
    std::string trashed_path;
    std::string trash_info_path;
    std::string file_identity;
  };

  void remember_record(const TrashRecord& rec);
  bool lookup_record(const std::string& token, TrashRecord& out);

  static constexpr size_t kMaxRecords = 2048;
  std::mutex mu_;
  std::list<std::string> lru_;
  std::map<std::string, TrashRecord> records_;
};

}  // namespace sunshine::services
