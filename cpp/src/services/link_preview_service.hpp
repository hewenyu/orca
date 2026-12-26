#pragma once

#include "common/json_canon.hpp"

#include <list>
#include <map>
#include <mutex>
#include <string>

namespace sunshine::services {

class LinkPreviewService {
 public:
  json get(const json& params);
  json image(const json& params);

  static bool is_url_allowed_and_public(const std::string& url,
                                        std::string& resolved_ip,
                                        std::string& scheme,
                                        std::string& host,
                                        int& port,
                                        std::string& path,
                                        std::string& err);

 private:
  struct CacheEntry {
    json value;
    size_t bytes = 0;
  };

  void put_cache(const std::string& key, const json& value, size_t bytes);
  bool get_cache(const std::string& key, json& out);

  static constexpr size_t kMaxEntries = 300;
  static constexpr size_t kMaxTotalBytes = 20 * 1024 * 1024;
  std::mutex mu_;
  size_t total_bytes_ = 0;
  std::list<std::string> lru_;
  std::map<std::string, CacheEntry> cache_;
};

}  // namespace sunshine::services
