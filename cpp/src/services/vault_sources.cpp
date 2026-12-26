#include "services/vault_transcript.hpp"

#include "common/utf_hash.hpp"
#include "crypto/crypto.hpp"

#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cerrno>
#include <filesystem>
#include <set>

namespace sunshine::services::vault {
namespace {

namespace fs = std::filesystem;
using Paths = std::vector<std::string>;

fs::path logs_dir(const std::string& file) {
  constexpr std::string_view suffix = "/.system_generated/logs/";
  auto start = file.rfind(suffix);
  if (start == std::string::npos) return {};
  return file.substr(0, start + suffix.size() - 1);
}

bool directory(const fs::path& path) {
  struct stat st {};
  return ::lstat(path.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

bool absent(const fs::path& path) {
  struct stat st {};
  return ::lstat(path.c_str(), &st) != 0 && errno == ENOENT;
}

bool chunk_order(const std::string& left, const std::string& right) {
  auto a = std::string_view(left);
  auto b = std::string_view(right);
  auto digit = [](char ch) { return ch >= '0' && ch <= '9'; };
  auto number = [&](std::string_view& s) {
    size_t digits = 0;
    while (digits < s.size() && digit(s[digits])) ++digits;
    auto value = s.substr(0, digits);
    s.remove_prefix(digits);
    while (value.size() > 1 && value.front() == '0') value.remove_prefix(1);
    return value;
  };
  while (!a.empty() && !b.empty()) {
    if (digit(a.front()) && digit(b.front())) {
      auto x = number(a);
      auto y = number(b);
      if (x.size() != y.size()) return x.size() < y.size();
      if (x != y) return x < y;
    } else {
      if (a.front() != b.front()) return a.front() < b.front();
      a.remove_prefix(1);
      b.remove_prefix(1);
    }
  }
  return a.size() == b.size() ? left < right : a.empty();
}

Paths chunks(const fs::path& folder) {
  Paths result;
  if (!directory(folder)) return result;
  std::error_code ec;
  fs::directory_iterator end;
  for (fs::directory_iterator it(folder, ec); !ec && it != end; it.increment(ec)) {
    auto path = it->path();
    if (path.extension() == ".jsonl" && is_valid_utf8(path.string()) && stamp(path.string())) {
      result.push_back(path.string());
    }
  }
  if (ec) return {};
  std::sort(result.begin(), result.end(), chunk_order);
  return result;
}

bool standalone(const fs::path& logs, const Source& files) {
  const auto chat = logs.parent_path().parent_path();
  const auto home = chat.parent_path().parent_path();
  if (!absent(home / "conversation_summaries.db")) return false;
  for (const auto* subdir : {"conversations", "presence", "annotations"}) {
    if (!absent(home / subdir)) return false;
  }
  std::set<fs::path> allowed{chat, logs.parent_path(), logs, logs / "chunks",
                             logs / "chunks/transcript", logs / "chunks/transcript_full"};
  for (const auto& variant : files.variants) {
    for (const auto& path : variant) allowed.insert(path);
  }
  std::error_code ec;
  fs::recursive_directory_iterator end;
  for (fs::recursive_directory_iterator it(chat, ec); !ec && it != end; it.increment(ec)) {
    if (!allowed.contains(it->path())) return false;
    struct stat st {};
    if (::lstat(it->path().c_str(), &st) != 0) return false;
    if (S_ISDIR(st.st_mode)) continue;
    if (!S_ISREG(st.st_mode) || st.st_nlink != 1) return false;
  }
  return !ec;
}

}  // namespace

std::string source_id(const std::string& agent, const std::string& path) {
  auto key = agent == "antigravity" ? logs_dir(path).string() : path;
  return agent + ":" + crypto::sha256_hex(key).substr(0, 24);
}

std::optional<Source> source(const std::string& agent, const std::string& path) {
  if (agent != "antigravity") {
    auto file = stamp(path);
    if (!file) return std::nullopt;
    return Source{*file, {{path}}};
  }
  const auto logs = logs_dir(path);
  if (logs.empty() || !directory(logs.parent_path().parent_path()) ||
      !directory(logs.parent_path()) || !directory(logs)) return std::nullopt;
  Source result{};
  for (auto file : {"transcript_full.jsonl", "transcript.jsonl"}) {
    auto candidate = (logs / file).string();
    if (stamp(candidate)) result.variants.push_back({candidate});
  }
  if (directory(logs / "chunks")) {
    for (auto sub : {"transcript_full", "transcript"}) {
      auto group = chunks(logs / "chunks" / sub);
      if (!group.empty()) result.variants.push_back(std::move(group));
    }
  }
  if (result.variants.empty()) return std::nullopt;
  result.managed = !standalone(logs, result);
  std::string signature = result.managed ? "managed" : "standalone";
  for (const auto& variant : result.variants) {
    for (const auto& candidate : variant) {
      auto file = stamp(candidate);
      if (!file) return std::nullopt;
      result.stamp.modified = std::max(result.stamp.modified, file->modified);
      signature += json::array({candidate, file->modified, file->signature}).dump();
    }
  }
  result.stamp.signature = crypto::sha256_hex(signature);
  return result;
}

bool remove_agy_transcripts(const Source& files, const std::string& sid) {
  if (files.managed || sid == "." || sid == ".." || sid.empty()) return false;
  const auto chat = logs_dir(files.path()).parent_path().parent_path();
  if (chat.filename() != sid || chat.parent_path().filename() != "brain") return false;
  const auto current = source("antigravity", files.path());
  if (!current || current->managed || current->stamp.signature != files.stamp.signature) return false;
  for (const auto& variant : files.variants) {
    for (const auto& file : variant) {
      if (::access(fs::path(file).parent_path().c_str(), W_OK | X_OK) != 0) return false;
    }
  }
  for (auto v = files.variants.rbegin(); v != files.variants.rend(); ++v) {
    for (auto f = v->rbegin(); f != v->rend(); ++f) {
      if (::unlink(f->c_str()) != 0) return false;
    }
  }
  return !source("antigravity", files.path());
}

}  // namespace sunshine::services::vault
