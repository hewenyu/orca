#pragma once

#include "common/json_canon.hpp"

#include <sys/types.h>
#include <optional>

namespace sunshine::pty {

// Used only by the opt-in idle experiment. Status alone is never a resume key.
class CodexActivity {
 public:
  bool enabled = false;
  std::string binary;
  void observe(json& row, int64_t now);
  void input(int64_t now) { input_at_ = now; }
  std::optional<json> probe(pid_t root, int master, const std::string& cwd, int64_t now);
  bool can_sleep(const json& expected, pid_t root, int master, const std::string& cwd, int64_t now) const;

 private:
  json completed_;
  std::string turn_id_;
  int64_t input_at_ = 0;
  int64_t started_ = 0;
  int64_t done_ = 0;
  int64_t next_probe_ = 0;
};

}  // namespace sunshine::pty
