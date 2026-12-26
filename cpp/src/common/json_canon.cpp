#include "common/json_canon.hpp"

#include "crypto/crypto.hpp"

#include <algorithm>
#include <cctype>
#include <vector>

namespace sunshine {

namespace {

void write_canonical(const json& v, std::string& out) {
  if (v.is_object()) {
    std::vector<std::string> keys;
    keys.reserve(v.size());
    for (auto it = v.begin(); it != v.end(); ++it) {
      keys.push_back(it.key());
    }
    std::sort(keys.begin(), keys.end());
    out.push_back('{');
    bool first = true;
    for (const auto& k : keys) {
      if (!first) out.push_back(',');
      first = false;
      out.append(json(k).dump());
      out.push_back(':');
      write_canonical(v.at(k), out);
    }
    out.push_back('}');
  } else if (v.is_array()) {
    out.push_back('[');
    for (size_t i = 0; i < v.size(); ++i) {
      if (i > 0) out.push_back(',');
      write_canonical(v[i], out);
    }
    out.push_back(']');
  } else {
    out.append(v.dump());
  }
}

}  // namespace

std::string canonical_json(const json& value) {
  std::string out;
  write_canonical(value, out);
  return out;
}

std::string canonical_sha256(const json& value) {
  return crypto::sha256_hex(canonical_json(value));
}

std::string trim_end(std::string_view s) {
  while (!s.empty()) {
    unsigned char c = static_cast<unsigned char>(s.back());
    if (c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\v' || c == '\f') {
      s.remove_suffix(1);
    } else {
      break;
    }
  }
  return std::string(s);
}

std::string trim(std::string_view s) {
  while (!s.empty()) {
    unsigned char c = static_cast<unsigned char>(s.front());
    if (c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\v' || c == '\f') {
      s.remove_prefix(1);
    } else {
      break;
    }
  }
  return trim_end(s);
}

}  // namespace sunshine
