#pragma once

#include "common/json_canon.hpp"

#include <string>

namespace sunshine::services {

class SkillsService {
 public:
  json discover(const json& params);
  static json codex_folders(const std::string& cwd, const std::string& codex_home);
  json plan_bundled_orca(const json& params);
  json execute_bundled_orca(const json& params);
  json auto_update_bundled_orca(const json& params);
  json preview_delete(const json& params);
  json remove(const json& params);

  // Used by CLI `sunshine skills list|get`
  static json cli_list();
  static json cli_get(const std::string& name,
                      const std::string& reference,
                      bool list_references,
                      bool full);

 private:
  json compute_plan();
};

}  // namespace sunshine::services
