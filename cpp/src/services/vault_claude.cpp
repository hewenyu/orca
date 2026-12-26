#include "services/vault_claude.hpp"

#include "common/utf_hash.hpp"

#include <algorithm>
#include <cstddef>
#ifdef __APPLE__
#include <CoreFoundation/CoreFoundation.h>
#else
#include <dlfcn.h>
#endif

namespace sunshine::services::vault {
namespace {

bool matches(const std::string& bucket, const std::string& path) {
  const auto encoded = claude_project_encoding(path);
  if (encoded == bucket) return true;
  if (encoded.size() <= 200) return false;
  if (claude_project_bucket_name(path) == bucket) return true;
  if (!path.ends_with('/')) return false;
  return claude_project_bucket_name(path.substr(0, path.find_last_not_of('/') + 1)) == bucket;
}

bool present(const json& record, const char* key) {
  auto it = record.find(key);
  return it != record.end() && !it->is_null();
}

}  // namespace

std::string composed_path(const std::string& path) {
  if (std::none_of(path.begin(), path.end(), [](unsigned char c) { return c > 127; }) ||
      path.find('\0') != std::string::npos) return path;
#ifdef __APPLE__
  auto text = CFStringCreateWithCString(nullptr, path.c_str(), kCFStringEncodingUTF8);
  if (!text) return path;
  auto normalized = CFStringCreateMutableCopy(nullptr, 0, text);
  CFRelease(text);
  if (!normalized) return path;
  CFStringNormalize(normalized, kCFStringNormalizationFormC);
  auto size = CFStringGetMaximumSizeForEncoding(CFStringGetLength(normalized), kCFStringEncodingUTF8) + 1;
  std::string result(static_cast<size_t>(size), '\0');
  auto ok = CFStringGetCString(normalized, result.data(), size, kCFStringEncodingUTF8);
  CFRelease(normalized);
  if (!ok) return path;
  result.resize(result.find('\0'));
  return result;
#else
  static auto lib = ::dlopen("libglib-2.0.so.0", RTLD_LOCAL | RTLD_LAZY);
  if (!lib) return path;
  using Normalize = char* (*)(const char*, std::ptrdiff_t, int);
  using Release = void (*)(void*);
  static auto normalize = reinterpret_cast<Normalize>(::dlsym(lib, "g_utf8_normalize"));
  static auto release = reinterpret_cast<Release>(::dlsym(lib, "g_free"));
  if (!normalize || !release) return path;
  constexpr int compose = 1;
  auto* normalized = normalize(path.c_str(), -1, compose);
  if (!normalized) return path;
  std::string result(normalized);
  release(normalized);
  return result;
#endif
}

void ClaudeSession::observe(const json& obj, const std::string& type, Transcript& data) {
  auto cwd = field(obj, "cwd");
  if (!cwd.empty() && !bucket.empty() && cwd != previous_cwd_) {
    auto normalized = composed_path(cwd);
    if (matches(bucket, cwd) || (normalized != cwd && matches(bucket, normalized))) {
      data.cwd = cwd;
      bucket.clear();
    }
    previous_cwd_ = cwd;
  }
  if (data.cwd.empty()) data.cwd = cwd;
  auto branch = field(obj, "gitBranch");
  auto timestamp = field(obj, "timestamp");
  if (timestamp.empty() || timestamp >= timestamp_) {
    if (!branch.empty()) data.branch = branch;
    if (!timestamp.empty()) timestamp_ = timestamp;
  }
  if (type == "custom-title") custom_title_ = field(obj, "customTitle");
  if (type == "ai-title" && !field(obj, "aiTitle").empty()) generated_title_ = field(obj, "aiTitle");
  data.title = custom_title_.empty() ? generated_title_ : custom_title_;
}

bool claude_placeholder(const json& frame, const json& message, const std::string& text) {
  if (field(message, "model") != "<synthetic>" || field(message, "role") != "assistant" ||
      trim(text) != "No response requested.") return false;
  if (present(message, "stop_reason") && message["stop_reason"] != "stop_sequence" && message["stop_reason"] != "end_turn") return false;
  if (present(message, "stop_sequence") && message["stop_sequence"] != "") return false;
  if (field(frame, "subtype") == "local_command") return false;
  for (auto flag : {"isApiErrorMessage", "is_api_error_message"}) {
    if (present(frame, flag) && frame[flag] == true) return false;
  }
  for (auto flag : {"error", "apiError", "api_error"}) {
    if (present(frame, flag) && frame[flag] != false && frame[flag] != "") return false;
  }
  for (auto flag : {"local_command_source", "local_command_run", "commandRun", "apiErrorStatus", "api_error_status"}) {
    if (present(frame, flag)) return false;
  }
  if (present(message, "usage")) {
    const auto& usage = message["usage"];
    if (!usage.is_object()) return false;
    for (auto key : {"input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"}) {
      if (present(usage, key) && usage[key] != 0) return false;
    }
  }
  return true;
}

}  // namespace sunshine::services::vault
