#pragma once

#include "common/json_canon.hpp"

#include <cstdint>
#include <list>
#include <map>
#include <optional>
#include <string_view>

namespace sunshine::pty {

inline constexpr std::string_view kProgramStatusReply =
    "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\";

// Report bodies only. Queries are answered locally in the PTY, even with no viewers.
std::optional<json> parse_program_status(std::string_view body);

// One record set per terminal incarnation. The reader owns it and publishes changes
// independently of the byte-stream subscribers. A JSON null removes the activity row.
class ProgramStatus {
 public:
  std::optional<json> apply(const json& report, int64_t now);

 private:
  struct Record {
    json fields;
    int64_t started_at;
    std::list<std::string>::iterator position;
  };
  std::map<std::string, Record> records_;
  std::list<std::string> order_;
  json previous_;
  bool ended_ = false;

  json project(int64_t now);
  std::string resolve_agent(std::string key) const;
};

}  // namespace sunshine::pty
