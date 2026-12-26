#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace sunshine {

// Decodes UTF-8 into UTF-16 code units matching JS TextDecoder('utf-8') (U+FFFD on invalid bytes).
// Sets lossless=false if any invalid UTF-8 byte sequence was encountered.
std::vector<uint16_t> utf8_to_utf16(std::string_view utf8, bool* lossless = nullptr);
bool is_valid_utf8(std::string_view utf8);
bool is_binary_buffer(std::string_view bytes);

// Dual-lane FNV over UTF-16 code units matching DiskBaselineSignatureBuilder exactly.
class DiskBaselineSignatureBuilder {
 public:
  void update(std::string_view utf8_chunk);
  void update_utf16(const std::vector<uint16_t>& units);
  std::string digest() const;
  uint64_t utf16_length() const { return utf16_len_; }

 private:
  uint32_t hash_a_ = 2166136261u;
  uint32_t hash_b_ = 84696351u;
  uint64_t utf16_len_ = 0;
};

std::string disk_signature_of_utf8(std::string_view bytes);

// Java 31-multiplier signed 32-bit hash over UTF-16 code units -> Math.abs(h).toString(36).
std::string java31_hash_base36(std::string_view utf8);
std::string claude_project_encoding(std::string_view path);
// Claude Code ~/.claude/projects/<bucket> directory encoding with 200-char hash cut.
std::string claude_project_bucket_name(std::string_view path);

// Raw 0x0a byte-stream line splitter so multi-byte UTF-8 split across read chunks stays intact.
class RawLineSplitter {
 public:
  std::vector<std::string> push(std::string_view chunk);
  std::string flush();

 private:
  std::string pending_;
};

}  // namespace sunshine
