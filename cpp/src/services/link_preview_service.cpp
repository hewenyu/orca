#include "services/link_preview_service.hpp"

#include "common/process.hpp"
#include "crypto/crypto.hpp"

#include <arpa/inet.h>
#include <netdb.h>
#include <netinet/in.h>
#include <sys/socket.h>

#include <algorithm>
#include <cctype>
#include <cstring>
#include <regex>
#include <sstream>

namespace sunshine::services {
namespace {

constexpr int kMaxRedirects = 4;
constexpr size_t kMaxHtmlBytes = 1024 * 1024;
constexpr size_t kMaxImageBytes = 2 * 1024 * 1024;

std::string to_lower(std::string_view s) {
  std::string out(s);
  std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return out;
}

bool is_private_ipv4(const struct in_addr& addr) {
  uint32_t ip = ntohl(addr.s_addr);
  if ((ip & 0xff000000u) == 0x00000000u) return true;  // 0.0.0.0/8
  if ((ip & 0xff000000u) == 0x0a000000u) return true;  // 10.0.0.0/8
  if ((ip & 0xffc00000u) == 0x64400000u) return true;  // 100.64.0.0/10
  if ((ip & 0xff000000u) == 0x7f000000u) return true;  // 127.0.0.0/8
  if ((ip & 0xffff0000u) == 0xa9fe0000u) return true;  // 169.254.0.0/16
  if ((ip & 0xfff00000u) == 0xac100000u) return true;  // 172.16.0.0/12
  if ((ip & 0xffff0000u) == 0xc0a80000u) return true;  // 192.168.0.0/16
  if ((ip & 0xf0000000u) == 0xe0000000u) return true;  // multicast/reserved
  return false;
}

bool is_private_ipv6(const struct in6_addr& addr) {
  const uint8_t* b = addr.s6_addr;
  if (IN6_IS_ADDR_UNSPECIFIED(&addr) || IN6_IS_ADDR_LOOPBACK(&addr) ||
      IN6_IS_ADDR_LINKLOCAL(&addr) || IN6_IS_ADDR_MULTICAST(&addr)) {
    return true;
  }
  if ((b[0] & 0xfe) == 0xfc) return true;  // fc00::/7 ULA
  if (IN6_IS_ADDR_V4MAPPED(&addr)) {
    struct in_addr v4 {};
    std::memcpy(&v4.s_addr, b + 12, 4);
    return is_private_ipv4(v4);
  }
  return false;
}

bool parse_url(const std::string& url,
               std::string& scheme,
               std::string& host,
               int& port,
               std::string& path,
               bool& has_userinfo) {
  has_userinfo = false;
  auto scheme_end = url.find("://");
  if (scheme_end == std::string::npos) return false;
  scheme = to_lower(url.substr(0, scheme_end));
  if (scheme != "http" && scheme != "https") return false;
  std::string rest = url.substr(scheme_end + 3);
  auto slash = rest.find_first_of("/?#");
  std::string authority = slash == std::string::npos ? rest : rest.substr(0, slash);
  path = slash == std::string::npos ? "/" : rest.substr(slash);
  if (authority.find('@') != std::string::npos) {
    has_userinfo = true;
    return false;
  }
  if (authority.empty()) return false;
  if (authority[0] == '[') {
    auto rb = authority.find(']');
    if (rb == std::string::npos) return false;
    host = authority.substr(1, rb - 1);
    if (rb + 1 < authority.size() && authority[rb + 1] == ':') {
      port = std::stoi(authority.substr(rb + 2));
    } else {
      port = scheme == "https" ? 443 : 80;
    }
  } else {
    auto colon = authority.rfind(':');
    if (colon != std::string::npos) {
      host = authority.substr(0, colon);
      try {
        port = std::stoi(authority.substr(colon + 1));
      } catch (...) {
        return false;
      }
    } else {
      host = authority;
      port = scheme == "https" ? 443 : 80;
    }
  }
  return port > 0 && port <= 65535 && !host.empty();
}

std::string extract_meta(const std::string& html, const std::string& key) {
  std::string lower = to_lower(html);
  std::string needle = to_lower(key);
  size_t pos = 0;
  while ((pos = lower.find("<meta", pos)) != std::string::npos) {
    auto end = lower.find('>', pos);
    if (end == std::string::npos) break;
    std::string tag = html.substr(pos, end - pos + 1);
    std::string tag_l = lower.substr(pos, end - pos + 1);
    pos = end + 1;
    if (tag_l.find(needle) == std::string::npos) continue;
    auto cpos = tag_l.find("content=");
    if (cpos == std::string::npos) continue;
    cpos += 8;
    if (cpos >= tag.size()) continue;
    char quote = tag[cpos];
    if (quote == '"' || quote == '\'') {
      auto close = tag.find(quote, cpos + 1);
      if (close != std::string::npos) return trim(tag.substr(cpos + 1, close - cpos - 1));
    }
  }
  return "";
}

std::string extract_title(const std::string& html) {
  std::string og = extract_meta(html, "og:title");
  if (!og.empty()) return og;
  std::string lower = to_lower(html);
  auto t1 = lower.find("<title");
  if (t1 == std::string::npos) return "";
  auto gt = lower.find('>', t1);
  auto t2 = lower.find("</title>", gt == std::string::npos ? t1 : gt);
  if (gt == std::string::npos || t2 == std::string::npos || t2 <= gt) return "";
  return trim(html.substr(gt + 1, t2 - gt - 1));
}

struct CurlFetchResult {
  int status = 0;
  std::string body;
  std::string location;
  std::string content_type;
  bool ok = false;
};

CurlFetchResult fetch_pinned_hop(const std::string& url,
                                 const std::string& host,
                                 int port,
                                 const std::string& resolved_ip,
                                 size_t max_bytes,
                                 bool stop_at_head_close) {
  CurlFetchResult out;
  std::string curl = proc::find_executable_in_path("curl", {"/usr/bin", "/opt/homebrew/bin"});
  if (curl.empty()) return out;
  std::string pin = host + ":" + std::to_string(port) + ":" + resolved_ip;
  auto res = proc::run_sync(
      curl,
      {"-sS", "--max-time", "5", "--max-filesize", std::to_string(max_bytes),
       "--resolve", pin, "-D", "-", "-o", "-", "--", url},
      {.timeout_ms = 6000, .max_output_bytes = max_bytes + 65536});
  if (res.timed_out || res.stdout_data.empty()) return out;
  auto sep = res.stdout_data.find("\r\n\r\n");
  size_t sep_len = 4;
  if (sep == std::string::npos) {
    sep = res.stdout_data.find("\n\n");
    sep_len = 2;
  }
  if (sep == std::string::npos) return out;
  std::string headers = res.stdout_data.substr(0, sep);
  std::string body = res.stdout_data.substr(sep + sep_len);
  if (stop_at_head_close) {
    std::string lower = to_lower(body);
    auto he = lower.find("</head>");
    if (he != std::string::npos) body.resize(he + 7);
  }
  out.body = std::move(body);
  std::istringstream iss(headers);
  std::string line;
  if (std::getline(iss, line)) {
    auto sp = line.find(' ');
    if (sp != std::string::npos && sp + 4 <= line.size()) {
      try {
        out.status = std::stoi(line.substr(sp + 1, 3));
      } catch (...) {
      }
    }
  }
  while (std::getline(iss, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    auto col = line.find(':');
    if (col == std::string::npos) continue;
    std::string k = to_lower(trim(line.substr(0, col)));
    std::string v = trim(line.substr(col + 1));
    if (k == "location") out.location = v;
    if (k == "content-type") out.content_type = v;
  }
  out.ok = out.status > 0;
  return out;
}

std::string resolve_redirect_url(const std::string& base_scheme,
                                 const std::string& base_host,
                                 int base_port,
                                 const std::string& location) {
  if (location.find("://") != std::string::npos) return location;
  std::string origin = base_scheme + "://" + base_host;
  if ((base_scheme == "http" && base_port != 80) || (base_scheme == "https" && base_port != 443)) {
    origin += ":" + std::to_string(base_port);
  }
  if (!location.empty() && location[0] == '/') return origin + location;
  return origin + "/" + location;
}

}  // namespace

bool LinkPreviewService::is_url_allowed_and_public(const std::string& url,
                                                   std::string& resolved_ip,
                                                   std::string& scheme,
                                                   std::string& host,
                                                   int& port,
                                                   std::string& path,
                                                   std::string& err) {
  bool has_userinfo = false;
  if (!parse_url(url, scheme, host, port, path, has_userinfo)) {
    err = has_userinfo ? "URL credentials are forbidden" : "Invalid or unsupported URL";
    return false;
  }
  std::string host_l = to_lower(host);
  if (host_l == "localhost" || host_l.ends_with(".localhost") ||
      host_l.ends_with(".local") || host_l.ends_with(".internal")) {
    err = "Private or local hostname blocked";
    return false;
  }
  struct addrinfo hints {};
  hints.ai_family = AF_UNSPEC;
  hints.ai_socktype = SOCK_STREAM;
  struct addrinfo* res = nullptr;
  int rc = ::getaddrinfo(host.c_str(), nullptr, &hints, &res);
  if (rc != 0 || !res) {
    err = "DNS lookup failed";
    return false;
  }
  bool any_public = false;
  for (struct addrinfo* p = res; p; p = p->ai_next) {
    if (p->ai_family == AF_INET) {
      auto* sa = reinterpret_cast<struct sockaddr_in*>(p->ai_addr);
      if (is_private_ipv4(sa->sin_addr)) {
        ::freeaddrinfo(res);
        err = "Resolved to private IPv4 address";
        return false;
      }
      if (!any_public) {
        char buf[INET_ADDRSTRLEN]{};
        ::inet_ntop(AF_INET, &sa->sin_addr, buf, sizeof(buf));
        resolved_ip = buf;
        any_public = true;
      }
    } else if (p->ai_family == AF_INET6) {
      auto* sa6 = reinterpret_cast<struct sockaddr_in6*>(p->ai_addr);
      if (is_private_ipv6(sa6->sin6_addr)) {
        ::freeaddrinfo(res);
        err = "Resolved to private IPv6 address";
        return false;
      }
      if (!any_public) {
        char buf[INET6_ADDRSTRLEN]{};
        ::inet_ntop(AF_INET6, &sa6->sin6_addr, buf, sizeof(buf));
        resolved_ip = buf;
        any_public = true;
      }
    }
  }
  ::freeaddrinfo(res);
  if (!any_public) {
    err = "No public IP resolved";
    return false;
  }
  return true;
}

void LinkPreviewService::put_cache(const std::string& key, const json& value, size_t bytes) {
  std::lock_guard<std::mutex> lk(mu_);
  auto it = cache_.find(key);
  if (it != cache_.end()) {
    total_bytes_ -= it->second.bytes;
    lru_.remove(key);
    cache_.erase(it);
  }
  while ((cache_.size() >= kMaxEntries || total_bytes_ + bytes > kMaxTotalBytes) && !lru_.empty()) {
    std::string oldest = lru_.back();
    lru_.pop_back();
    auto oit = cache_.find(oldest);
    if (oit != cache_.end()) {
      total_bytes_ -= oit->second.bytes;
      cache_.erase(oit);
    }
  }
  cache_[key] = CacheEntry{value, bytes};
  lru_.push_front(key);
  total_bytes_ += bytes;
}

bool LinkPreviewService::get_cache(const std::string& key, json& out) {
  std::lock_guard<std::mutex> lk(mu_);
  auto it = cache_.find(key);
  if (it == cache_.end()) return false;
  out = it->second.value;
  lru_.remove(key);
  lru_.push_front(key);
  return true;
}

json LinkPreviewService::get(const json& params) {
  std::string url = params.value("url", "");
  json cached;
  if (get_cache("meta:" + url, cached)) return cached;

  std::string cur = url;
  for (int hop = 0; hop <= kMaxRedirects; ++hop) {
    std::string ip, scheme, host, path, err;
    int port = 0;
    if (!is_url_allowed_and_public(cur, ip, scheme, host, port, path, err)) {
      return json{{"error", {{"code", "ssrf_blocked"}, {"message", err}}}};
    }
    auto res = fetch_pinned_hop(cur, host, port, ip, kMaxHtmlBytes, true);
    if (!res.ok) {
      return json{{"error", {{"code", "fetch_failed"}, {"message", "Unable to fetch link preview"}}}};
    }
    if (res.status >= 300 && res.status < 400 && !res.location.empty()) {
      cur = resolve_redirect_url(scheme, host, port, res.location);
      continue;
    }
    json preview{
        {"url", url},
        {"finalUrl", cur},
        {"title", extract_title(res.body)},
        {"description", extract_meta(res.body, "og:description")},
        {"image", extract_meta(res.body, "og:image")},
        {"siteName", extract_meta(res.body, "og:site_name")},
    };
    if (preview["description"].get<std::string>().empty()) {
      preview["description"] = extract_meta(res.body, "description");
    }
    put_cache("meta:" + url, preview, preview.dump().size());
    return preview;
  }
  return json{{"error", {{"code", "too_many_redirects"}, {"message", "Exceeded redirect limit"}}}};
}

json LinkPreviewService::image(const json& params) {
  std::string url = params.value("url", "");
  json cached;
  if (get_cache("img:" + url, cached)) return cached;

  std::string cur = url;
  for (int hop = 0; hop <= kMaxRedirects; ++hop) {
    std::string ip, scheme, host, path, err;
    int port = 0;
    if (!is_url_allowed_and_public(cur, ip, scheme, host, port, path, err)) {
      return json{{"error", {{"code", "ssrf_blocked"}, {"message", err}}}};
    }
    auto res = fetch_pinned_hop(cur, host, port, ip, kMaxImageBytes, false);
    if (!res.ok) {
      return json{{"error", {{"code", "fetch_failed"}, {"message", "Unable to fetch preview image"}}}};
    }
    if (res.status >= 300 && res.status < 400 && !res.location.empty()) {
      cur = resolve_redirect_url(scheme, host, port, res.location);
      continue;
    }
    std::vector<uint8_t> raw(res.body.begin(), res.body.end());
    std::string b64 = crypto::base64_encode(raw);
    json result{
        {"contentType", res.content_type.empty() ? "image/png" : res.content_type},
        {"dataBase64", b64},
    };
    put_cache("img:" + url, result, b64.size());
    return result;
  }
  return json{{"error", {{"code", "too_many_redirects"}, {"message", "Exceeded redirect limit"}}}};
}

}  // namespace sunshine::services
