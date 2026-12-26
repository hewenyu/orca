#pragma once
#include "common/json_canon.hpp"

#include <cstdint>
#include <deque>
#include <optional>
#include <string_view>

namespace sunshine::pty {

// Stream cursors count completed lines, never visual rows after wrap or resize.
class TerminalTail {
 public:
  void text(std::string_view scalar);
  void control(char c);
  json read(std::optional<uint64_t> cursor, int limit) const;

 private:
  struct Line {
    std::string text;
    size_t units = 0;
  };
  std::deque<Line> lines_;
  Line current_;
  bool pending_cr_ = false;
  bool truncated_ = false;
  size_t length_ = 0;
  uint64_t completed_ = 0;
};
}  // namespace sunshine::pty
