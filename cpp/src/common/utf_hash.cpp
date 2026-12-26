#include "common/utf_hash.hpp"

#include <algorithm>
#include <cstdio>

namespace sunshine {

namespace {

void append_codepoint_utf16(uint32_t cp, std::vector<uint16_t>& out) {
  if (cp <= 0xffffu) {
    out.push_back(static_cast<uint16_t>(cp));
  } else {
    cp -= 0x10000u;
    out.push_back(static_cast<uint16_t>(0xd800u + (cp >> 10)));
    out.push_back(static_cast<uint16_t>(0xdc00u + (cp & 0x3ffu)));
  }
}

std::string to_base36(uint64_t val) {
  if (val == 0) return "0";
  static constexpr char kDigits[] = "0123456789abcdefghijklmnopqrstuvwxyz";
  std::string out;
  while (val > 0) {
    out.push_back(kDigits[val % 36]);
    val /= 36;
  }
  std::reverse(out.begin(), out.end());
  return out;
}

}  // namespace

std::vector<uint16_t> utf8_to_utf16(std::string_view utf8, bool* lossless) {
  std::vector<uint16_t> out;
  out.reserve(utf8.size());
  bool ok = true;
  size_t i = 0;
  const size_t n = utf8.size();
  while (i < n) {
    uint8_t b0 = static_cast<uint8_t>(utf8[i]);
    if (b0 < 0x80) {
      out.push_back(b0);
      ++i;
    } else if ((b0 & 0xe0) == 0xc0 && i + 1 < n) {
      uint8_t b1 = static_cast<uint8_t>(utf8[i + 1]);
      if ((b1 & 0xc0) != 0x80) {
        ok = false;
        out.push_back(0xfffdu);
        ++i;
        continue;
      }
      uint32_t cp = ((uint32_t(b0 & 0x1f) << 6) | uint32_t(b1 & 0x3f));
      if (cp < 0x80) {
        ok = false;
        out.push_back(0xfffdu);
      } else {
        out.push_back(static_cast<uint16_t>(cp));
      }
      i += 2;
    } else if ((b0 & 0xf0) == 0xe0 && i + 2 < n) {
      uint8_t b1 = static_cast<uint8_t>(utf8[i + 1]);
      uint8_t b2 = static_cast<uint8_t>(utf8[i + 2]);
      if ((b1 & 0xc0) != 0x80 || (b2 & 0xc0) != 0x80) {
        ok = false;
        out.push_back(0xfffdu);
        ++i;
        continue;
      }
      uint32_t cp = ((uint32_t(b0 & 0x0f) << 12) | (uint32_t(b1 & 0x3f) << 6) | uint32_t(b2 & 0x3f));
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) {
        ok = false;
        out.push_back(0xfffdu);
      } else {
        out.push_back(static_cast<uint16_t>(cp));
      }
      i += 3;
    } else if ((b0 & 0xf8) == 0xf0 && i + 3 < n) {
      uint8_t b1 = static_cast<uint8_t>(utf8[i + 1]);
      uint8_t b2 = static_cast<uint8_t>(utf8[i + 2]);
      uint8_t b3 = static_cast<uint8_t>(utf8[i + 3]);
      if ((b1 & 0xc0) != 0x80 || (b2 & 0xc0) != 0x80 || (b3 & 0xc0) != 0x80) {
        ok = false;
        out.push_back(0xfffdu);
        ++i;
        continue;
      }
      uint32_t cp = ((uint32_t(b0 & 0x07) << 18) | (uint32_t(b1 & 0x3f) << 12) |
                     (uint32_t(b2 & 0x3f) << 6) | uint32_t(b3 & 0x3f));
      if (cp < 0x10000 || cp > 0x10ffff) {
        ok = false;
        out.push_back(0xfffdu);
      } else {
        append_codepoint_utf16(cp, out);
      }
      i += 4;
    } else {
      ok = false;
      out.push_back(0xfffdu);
      ++i;
    }
  }
  if (lossless) *lossless = ok;
  return out;
}

bool is_valid_utf8(std::string_view utf8) {
  bool ok = true;
  (void)utf8_to_utf16(utf8, &ok);
  return ok;
}

bool is_binary_buffer(std::string_view bytes) {
  size_t limit = std::min<size_t>(bytes.size(), 8192);
  for (size_t i = 0; i < limit; ++i) {
    if (bytes[i] == '\0') return true;
  }
  return false;
}

void DiskBaselineSignatureBuilder::update(std::string_view utf8_chunk) {
  update_utf16(utf8_to_utf16(utf8_chunk));
}

void DiskBaselineSignatureBuilder::update_utf16(const std::vector<uint16_t>& units) {
  for (uint16_t code : units) {
    hash_a_ ^= code;
    hash_a_ *= 16777619u;
    hash_b_ = (hash_b_ ^ code) * 1099511627u;
    ++utf16_len_;
  }
}

std::string DiskBaselineSignatureBuilder::digest() const {
  char buf[96];
  std::snprintf(buf, sizeof(buf), "%x-%x-%llx", hash_a_, hash_b_,
                static_cast<unsigned long long>(utf16_len_));
  return std::string(buf);
}

std::string disk_signature_of_utf8(std::string_view bytes) {
  DiskBaselineSignatureBuilder b;
  b.update(bytes);
  return b.digest();
}

std::string java31_hash_base36(std::string_view utf8) {
  auto units = utf8_to_utf16(utf8);
  int32_t h = 0;
  for (uint16_t u : units) {
    h = static_cast<int32_t>(static_cast<uint32_t>(h) * 31u + static_cast<uint32_t>(u));
  }
  int64_t mag = static_cast<int64_t>(h);
  if (mag < 0) mag = -mag;
  return to_base36(static_cast<uint64_t>(mag));
}

std::string claude_project_encoding(std::string_view path) {
  std::string norm;
  norm.reserve(path.size());
  for (char c : path) {
    if (c == '\\') c = '/';
    if (c != '/' || norm.empty() || norm.back() != '/') norm.push_back(c);
  }
  if (norm.size() > 1 && (path.starts_with("//") || path.starts_with("\\\\"))) norm.insert(norm.begin(), '/');
  while (norm.size() > 1 && norm.back() == '/' && !(norm.size() == 3 && norm[1] == ':')) {
    norm.pop_back();
  }
  std::string encoded;
  encoded.reserve(norm.size());
  for (uint16_t c : utf8_to_utf16(norm)) {
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
      encoded.push_back(static_cast<char>(c));
    } else {
      encoded.push_back('-');
    }
  }
  return encoded;
}

std::string claude_project_bucket_name(std::string_view path) {
  auto encoded = claude_project_encoding(path);
  if (encoded.size() > 200) {
    return encoded.substr(0, 200) + "-" + java31_hash_base36(path);
  }
  return encoded;
}

std::vector<std::string> RawLineSplitter::push(std::string_view chunk) {
  std::vector<std::string> lines;
  pending_.append(chunk);
  size_t start = 0;
  while (true) {
    size_t nl = pending_.find('\n', start);
    if (nl == std::string::npos) break;
    size_t end = nl;
    if (end > start && pending_[end - 1] == '\r') --end;
    lines.emplace_back(pending_.data() + start, end - start);
    start = nl + 1;
  }
  if (start > 0) {
    pending_.erase(0, start);
  }
  return lines;
}

std::string RawLineSplitter::flush() {
  std::string out = std::move(pending_);
  pending_.clear();
  if (!out.empty() && out.back() == '\r') out.pop_back();
  return out;
}

}  // namespace sunshine
