#pragma once

#include "common/json_canon.hpp"

#include <cstdint>
#include <deque>
#include <map>
#include <optional>
#include <string>

namespace sunshine::pty {

class PromptReceipts {
 public:
  void observe(const json& activity);
  void supersede();
  void begin(const std::string& id, const std::string& fingerprint, const std::string& incarnation,
             int64_t pasted_at, int64_t entered_at);
  json settle(const std::string& id, bool written, size_t bytes);
  std::optional<json> lookup(const std::string& id, const std::string& fingerprint) const;

 private:
  struct Entry {
    std::string fingerprint;
    json result;
  };
  std::map<std::string, Entry> receipts_;
  std::deque<std::string> order_;
  std::string pending_;
  std::string provider_;
  std::string state_;
  int64_t generation_ = 0;
  int64_t working_ = 0;
  int64_t permissions_ = 0;
};

}  // namespace sunshine::pty
