#include "pty/terminal_tail.hpp"

#include <algorithm>

namespace sunshine::pty {
namespace {
constexpr size_t kTailLines = 2000;
constexpr size_t kTailUnits = 256 * 1024;
constexpr size_t kLineUnits = 4000;
constexpr size_t kPreviewUnits = 32 * 1024;

size_t previous_scalar(std::string_view s, size_t end) {
  --end;
  while (end && (s[end] & 0xc0) == 0x80) --end;
  return end;
}
}  // namespace

void TerminalTail::text(std::string_view scalar) {
  if (pending_cr_) {
    current_ = {};
    pending_cr_ = false;
  }
  current_.text.append(scalar);
  current_.units += scalar.size() == 4 ? 2 : 1;
  if (current_.units > kLineUnits) {
    size_t start = 1;
    while (start < current_.text.size() && (current_.text[start] & 0xc0) == 0x80) ++start;
    current_.units -= start == 4 ? 2 : 1;
    current_.text.erase(0, start);
    truncated_ = true;
  }
}

void TerminalTail::control(char c) {
  if (c == '\r') {
    pending_cr_ = true;
  } else if (c == '\b' && !current_.text.empty()) {
    auto start = previous_scalar(current_.text, current_.text.size());
    current_.units -= current_.text.size() - start == 4 ? 2 : 1;
    current_.text.resize(start);
  } else if (c == '\t') {
    text("\t");
  } else if (c == '\n') {
    pending_cr_ = false;
    length_ += current_.units;
    lines_.push_back(std::move(current_));
    current_ = {};
    ++completed_;
    while (lines_.size() > kTailLines || length_ > kTailUnits) {
      length_ -= lines_.front().units;
      lines_.pop_front();
      truncated_ = true;
    }
  }
}

json TerminalTail::read(std::optional<uint64_t> cursor, int limit) const {
  const auto oldest = completed_ - lines_.size();
  size_t count = std::min<size_t>(kTailLines, limit > 0 ? limit : cursor ? kTailLines : 120);
  bool truncated = truncated_, limited = false;
  auto next = completed_;
  std::vector<std::string> tail;
  if (cursor) {
    auto start = std::clamp(*cursor, oldest, completed_);
    next = std::min(completed_, start + count);
    limited = next < completed_;
    truncated = *cursor < oldest;
    for (auto i = start; i < next; ++i) tail.push_back(lines_[i - oldest].text);
  } else {
    size_t total = lines_.size() + !current_.text.empty();
    size_t remaining = kPreviewUnits;
    for (size_t i = total; i && tail.size() < count && remaining; --i) {
      auto& line = i > lines_.size() ? current_ : lines_[i - 1];
      if (line.units <= remaining) {
        remaining -= line.units;
        tail.push_back(line.text);
      } else {
        auto pos = line.text.size();
        while (pos && remaining) {
          auto from = previous_scalar(line.text, pos);
          size_t units = pos - from == 4 ? 2 : 1;
          if (remaining < units) break;
          remaining -= units;
          pos = from;
        }
        tail.push_back(line.text.substr(pos));
        limited = true;
        break;
      }
    }
    limited |= tail.size() < total;
    std::reverse(tail.begin(), tail.end());
  }
  return {{"source", "stream"}, {"truncated", truncated}, {"limited", limited},
          {"nextCursor", std::to_string(next)}, {"latestCursor", std::to_string(completed_)},
          {"oldestCursor", std::to_string(oldest)}, {"returnedLineCount", tail.size()}, {"tail", tail}};
}
}  // namespace sunshine::pty
