#include "services/files_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <sys/stat.h>
#include <unistd.h>

#ifdef __linux__
#include <sys/inotify.h>
#elif defined(__APPLE__)
#include <sys/event.h>
#endif

#include <algorithm>
#include <cctype>
#include <cstring>
#include <filesystem>
#include <set>
#include <sstream>

namespace sunshine::services {
namespace {

constexpr size_t kMaxReadBytes = 10 * 1024 * 1024;
constexpr size_t kDefaultPreviewBytes = 512 * 1024;
constexpr size_t kDefaultChunkBytes = 256 * 1024;
constexpr int kDefaultMaxSearchResults = 2000;
constexpr int kDefaultMaxListFiles = 20000;

std::string pick_root(const json& params) {
  for (const char* k : {"rootPath", "worktreePath", "root", "cwd"}) {
    if (params.contains(k) && params[k].is_string()) return params[k].get<std::string>();
  }
  return "";
}

std::string pick_rel(const json& params) {
  for (const char* k : {"relativePath", "path", "filePath"}) {
    if (params.contains(k) && params[k].is_string()) return params[k].get<std::string>();
  }
  return "";
}

std::string to_lower(std::string_view s) {
  std::string out;
  out.reserve(s.size());
  for (unsigned char c : s) out.push_back(static_cast<char>(std::tolower(c)));
  return out;
}

std::string make_rel_path(const std::string& root_real, const std::string& abs_path) {
  if (abs_path == root_real) return "";
  if (abs_path.size() > root_real.size() &&
      abs_path.compare(0, root_real.size(), root_real) == 0 &&
      abs_path[root_real.size()] == '/') {
    return abs_path.substr(root_real.size() + 1);
  }
  return abs_path;
}

int64_t stat_mtime_ms(const struct stat& st) {
#ifdef __APPLE__
  return static_cast<int64_t>(st.st_mtimespec.tv_sec) * 1000LL +
         static_cast<int64_t>(st.st_mtimespec.tv_nsec) / 1000000LL;
#else
  return static_cast<int64_t>(st.st_mtim.tv_sec) * 1000LL +
         static_cast<int64_t>(st.st_mtim.tv_nsec) / 1000000LL;
#endif
}

std::string inode_key(const struct stat& st) {
  return std::to_string(static_cast<unsigned long long>(st.st_dev)) + ":" +
         std::to_string(static_cast<unsigned long long>(st.st_ino));
}

bool should_skip_dir_name(std::string_view name, bool include_hidden) {
  if (name == ".git" || name == ".jj") return true;
  if (!include_hidden && !name.empty() && name[0] == '.') return true;
  if (name == "node_modules" || name == "target" || name == "__pycache__") return false;
  return false;
}

bool copy_recursive(const std::string& src, const std::string& dst, std::string& err) {
  struct stat st {};
  if (::lstat(src.c_str(), &st) != 0) {
    err = std::strerror(errno);
    return false;
  }
  if (S_ISLNK(st.st_mode)) {
    char buf[4096];
    ssize_t n = ::readlink(src.c_str(), buf, sizeof(buf) - 1);
    if (n < 0) {
      err = std::strerror(errno);
      return false;
    }
    buf[n] = '\0';
    if (::symlink(buf, dst.c_str()) != 0) {
      err = std::strerror(errno);
      return false;
    }
    return true;
  }
  if (S_ISDIR(st.st_mode)) {
    if (!fs::ensure_dir(dst, st.st_mode & 0777)) {
      err = "failed to create destination directory";
      return false;
    }
    DIR* dir = ::opendir(src.c_str());
    if (!dir) {
      err = std::strerror(errno);
      return false;
    }
    while (struct dirent* ent = ::readdir(dir)) {
      std::string name(ent->d_name);
      if (name == "." || name == "..") continue;
      if (!copy_recursive(fs::join_path(src, name), fs::join_path(dst, name), err)) {
        ::closedir(dir);
        return false;
      }
    }
    ::closedir(dir);
    return true;
  }
  if (S_ISREG(st.st_mode)) {
    int in_fd = ::open(src.c_str(), O_RDONLY);
    if (in_fd < 0) {
      err = std::strerror(errno);
      return false;
    }
    int out_fd = ::open(dst.c_str(), O_WRONLY | O_CREAT | O_EXCL, st.st_mode & 0777);
    if (out_fd < 0) {
      int e = errno;
      ::close(in_fd);
      err = std::strerror(e);
      return false;
    }
    char buf[65536];
    while (true) {
      ssize_t r = ::read(in_fd, buf, sizeof(buf));
      if (r < 0) {
        if (errno == EINTR) continue;
        err = std::strerror(errno);
        ::close(in_fd);
        ::close(out_fd);
        ::unlink(dst.c_str());
        return false;
      }
      if (r == 0) break;
      ssize_t off = 0;
      while (off < r) {
        ssize_t w = ::write(out_fd, buf + off, static_cast<size_t>(r - off));
        if (w < 0) {
          if (errno == EINTR) continue;
          err = std::strerror(errno);
          ::close(in_fd);
          ::close(out_fd);
          ::unlink(dst.c_str());
          return false;
        }
        off += w;
      }
    }
    ::close(in_fd);
    ::close(out_fd);
    return true;
  }
  err = "unsupported file type";
  return false;
}

bool remove_recursive(const std::string& path, std::string& err) {
  struct stat st {};
  if (::lstat(path.c_str(), &st) != 0) {
    err = std::strerror(errno);
    return false;
  }
  if (S_ISDIR(st.st_mode) && !S_ISLNK(st.st_mode)) {
    DIR* dir = ::opendir(path.c_str());
    if (!dir) {
      err = std::strerror(errno);
      return false;
    }
    while (struct dirent* ent = ::readdir(dir)) {
      std::string name(ent->d_name);
      if (name == "." || name == "..") continue;
      if (!remove_recursive(fs::join_path(path, name), err)) {
        ::closedir(dir);
        return false;
      }
    }
    ::closedir(dir);
    if (::rmdir(path.c_str()) != 0) {
      err = std::strerror(errno);
      return false;
    }
    return true;
  }
  if (::unlink(path.c_str()) != 0) {
    err = std::strerror(errno);
    return false;
  }
  return true;
}

std::string mime_guess(const std::string& path) {
  std::string lower = to_lower(path);
  auto ends = [&](std::string_view suf) {
    return lower.size() >= suf.size() &&
           lower.compare(lower.size() - suf.size(), suf.size(), suf) == 0;
  };
  if (ends(".png")) return "image/png";
  if (ends(".jpg") || ends(".jpeg")) return "image/jpeg";
  if (ends(".gif")) return "image/gif";
  if (ends(".webp")) return "image/webp";
  if (ends(".svg")) return "image/svg+xml";
  if (ends(".pdf")) return "application/pdf";
  if (ends(".json")) return "application/json";
  if (ends(".md")) return "text/markdown";
  if (ends(".ts") || ends(".tsx") || ends(".js") || ends(".jsx") ||
      ends(".cpp") || ends(".hpp") || ends(".h") || ends(".c") ||
      ends(".rs") || ends(".py") || ends(".go") || ends(".sh") ||
      ends(".css") || ends(".html") || ends(".txt") || ends(".yaml") ||
      ends(".yml") || ends(".toml")) {
    return "text/plain";
  }
  return "application/octet-stream";
}

bool parse_expected_sig(const std::string& sig, uint64_t& expected_utf16_len) {
  auto last_dash = sig.rfind('-');
  if (last_dash == std::string::npos || last_dash + 1 >= sig.size()) return false;
  uint64_t val = 0;
  for (size_t i = last_dash + 1; i < sig.size(); ++i) {
    char c = sig[i];
    if (c < '0' || c > '9') return false;
    val = val * 10 + static_cast<uint64_t>(c - '0');
  }
  expected_utf16_len = val;
  return true;
}

void collect_files_walk(const std::string& root_real,
                        const std::string& dir_path,
                        bool include_hidden,
                        bool include_ignored,
                        size_t max_files,
                        size_t max_depth,
                        size_t depth,
                        std::vector<std::string>& out) {
  if (out.size() >= max_files || depth > max_depth) return;
  DIR* dir = ::opendir(dir_path.c_str());
  if (!dir) return;
  std::vector<std::string> names;
  while (struct dirent* ent = ::readdir(dir)) {
    std::string name(ent->d_name);
    if (name == "." || name == "..") continue;
    names.push_back(std::move(name));
  }
  ::closedir(dir);
  std::sort(names.begin(), names.end());
  for (const auto& name : names) {
    if (out.size() >= max_files) break;
    if (should_skip_dir_name(name, include_hidden)) continue;
    if (!include_ignored && (name == "node_modules" || name == "dist" || name == "build" || name == "out")) {
      continue;
    }
    std::string full = fs::join_path(dir_path, name);
    struct stat st {};
    if (::lstat(full.c_str(), &st) != 0) continue;
    if (S_ISDIR(st.st_mode)) {
      collect_files_walk(root_real, full, include_hidden, include_ignored, max_files, max_depth, depth + 1, out);
    } else if (S_ISREG(st.st_mode) || S_ISLNK(st.st_mode)) {
      out.push_back(make_rel_path(root_real, full));
    }
  }
}

std::string simple_format_text(const std::string& content, const std::string& path) {
  std::string lower = to_lower(path);
  auto ends = [&](std::string_view suf) {
    return lower.size() >= suf.size() &&
           lower.compare(lower.size() - suf.size(), suf.size(), suf) == 0;
  };
  if (ends(".json")) {
    try {
      json parsed = json::parse(content);
      return parsed.dump(2) + "\n";
    } catch (...) {
      return content;
    }
  }
  // Minimal whitespace normalization fallback for non-JSON when external formatter is absent.
  std::istringstream iss(content);
  std::ostringstream oss;
  std::string line;
  bool first = true;
  while (std::getline(iss, line)) {
    if (!first) oss << '\n';
    first = false;
    while (!line.empty() && (line.back() == ' ' || line.back() == '\t' || line.back() == '\r')) {
      line.pop_back();
    }
    oss << line;
  }
  if (!content.empty() && content.back() == '\n') oss << '\n';
  return oss.str();
}

}  // namespace

FilesService::~FilesService() {
  stop_all_watches();
  std::lock_guard<std::mutex> lk(uploads_mu_);
  for (auto& [_, u] : uploads_) {
    if (u.fd >= 0) ::close(u.fd);
    if (!u.temp_path.empty()) ::unlink(u.temp_path.c_str());
  }
  uploads_.clear();
}

std::shared_ptr<std::mutex> FilesService::get_path_mutex(const std::string& key) {
  std::lock_guard<std::mutex> lk(locks_mu_);
  auto& slot = path_locks_[key];
  if (!slot) slot = std::make_shared<std::mutex>();
  return slot;
}

std::shared_ptr<std::mutex> FilesService::get_inode_mutex(const std::string& key) {
  std::lock_guard<std::mutex> lk(locks_mu_);
  auto& slot = inode_locks_[key];
  if (!slot) slot = std::make_shared<std::mutex>();
  return slot;
}

json FilesService::read_dir(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  bool include_hidden = params.value("includeHidden", true);
  std::optional<std::string> target;
  if (rel.empty() || rel == ".") {
    std::string root_real = fs::realpath_safe(root);
    if (!root_real.empty() && fs::is_directory(root_real)) target = root_real;
  } else {
    target = fs::resolve_confined_path(root, rel, false, false, true);
  }
  if (!target) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Path escapes worktree root or is missing"}}}};
  }
  DIR* dir = ::opendir(target->c_str());
  if (!dir) {
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  }
  std::string root_real = fs::realpath_safe(root);
  json entries = json::array();
  while (struct dirent* ent = ::readdir(dir)) {
    std::string name(ent->d_name);
    if (name == "." || name == "..") continue;
    if (!include_hidden && !name.empty() && name[0] == '.') continue;
    std::string full = fs::join_path(*target, name);
    struct stat lst {};
    if (::lstat(full.c_str(), &lst) != 0) continue;
    bool is_symlink = S_ISLNK(lst.st_mode);
    struct stat st = lst;
    if (is_symlink) ::stat(full.c_str(), &st);
    bool is_dir = S_ISDIR(st.st_mode);
    entries.push_back(json{
        {"name", name},
        {"relativePath", make_rel_path(root_real, full)},
        {"isDirectory", is_dir},
        {"isSymlink", is_symlink},
        {"size", is_dir ? 0 : static_cast<int64_t>(st.st_size)},
        {"mtimeMs", stat_mtime_ms(st)},
    });
  }
  ::closedir(dir);
  std::sort(entries.begin(), entries.end(), [](const json& a, const json& b) {
    bool ad = a.value("isDirectory", false);
    bool bd = b.value("isDirectory", false);
    if (ad != bd) return ad > bd;
    return to_lower(a.value("name", "")) < to_lower(b.value("name", ""));
  });
  return json{{"entries", entries}, {"path", make_rel_path(root_real, *target)}};
}

json FilesService::stat(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  auto target = fs::resolve_confined_path(root, rel, false, false, true);
  if (!target) return json{{"exists", false}};
  struct stat st {};
  if (::stat(target->c_str(), &st) != 0) return json{{"exists", false}};
  auto id = fs::file_identity(*target, true);
  return json{
      {"exists", true},
      {"isFile", S_ISREG(st.st_mode)},
      {"isDirectory", S_ISDIR(st.st_mode)},
      {"size", static_cast<int64_t>(st.st_size)},
      {"mtimeMs", stat_mtime_ms(st)},
      {"fileIdentity", id ? json(*id) : json(nullptr)},
      {"mimeType", mime_guess(*target)},
  };
}

json FilesService::read_preview(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  size_t max_bytes = static_cast<size_t>(params.value("maxBytes", static_cast<int64_t>(kDefaultPreviewBytes)));
  if (max_bytes == 0 || max_bytes > kMaxReadBytes) max_bytes = kDefaultPreviewBytes;
  auto target = fs::resolve_confined_path(root, rel, false, false, true);
  if (!target) {
    return json{{"error", {{"code", "not_found"}, {"message", "File not found or outside root"}}}};
  }
  struct stat st {};
  if (::stat(target->c_str(), &st) != 0 || !S_ISREG(st.st_mode)) {
    return json{{"error", {{"code", "not_file"}, {"message", "Target is not a regular file"}}}};
  }
  int fd = ::open(target->c_str(), O_RDONLY);
  if (fd < 0) return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  std::string buf;
  buf.resize(std::min<size_t>(static_cast<size_t>(st.st_size), max_bytes));
  size_t total = 0;
  while (total < buf.size()) {
    ssize_t r = ::read(fd, buf.data() + total, buf.size() - total);
    if (r <= 0) break;
    total += static_cast<size_t>(r);
  }
  ::close(fd);
  buf.resize(total);
  bool binary = is_binary_buffer(buf);
  bool truncated = static_cast<size_t>(st.st_size) > total;
  if (binary) {
    return json{
        {"binary", true},
        {"truncated", truncated},
        {"size", static_cast<int64_t>(st.st_size)},
        {"mtimeMs", stat_mtime_ms(st)},
        {"mimeType", mime_guess(*target)},
        {"content", ""},
    };
  }
  return json{
      {"binary", false},
      {"truncated", truncated},
      {"size", static_cast<int64_t>(st.st_size)},
      {"mtimeMs", stat_mtime_ms(st)},
      {"mimeType", mime_guess(*target)},
      {"content", buf},
      {"diskSignature", truncated ? json(nullptr) : json(disk_signature_of_utf8(buf))},
  };
}

json FilesService::read(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  size_t max_bytes = static_cast<size_t>(params.value("maxBytes", static_cast<int64_t>(kMaxReadBytes)));
  bool as_base64 = params.value("encoding", std::string("utf8")) == "base64";
  auto target = fs::resolve_confined_path(root, rel, false, false, true);
  if (!target) {
    return json{{"error", {{"code", "not_found"}, {"message", "File not found or outside root"}}}};
  }
  struct stat st {};
  if (::stat(target->c_str(), &st) != 0 || !S_ISREG(st.st_mode)) {
    return json{{"error", {{"code", "not_file"}, {"message", "Target is not a regular file"}}}};
  }
  if (static_cast<size_t>(st.st_size) > max_bytes) {
    return json{{"error", {{"code", "file_too_large"}, {"message", "File exceeds maximum read size"}}}};
  }
  auto bytes = fs::read_file(*target, max_bytes);
  if (!bytes) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to read file"}}}};
  }
  if (as_base64) {
    std::vector<uint8_t> raw(bytes->begin(), bytes->end());
    return json{
        {"content", crypto::base64_encode(raw)},
        {"encoding", "base64"},
        {"size", static_cast<int64_t>(bytes->size())},
        {"mtimeMs", stat_mtime_ms(st)},
        {"mimeType", mime_guess(*target)},
    };
  }
  if (is_binary_buffer(*bytes)) {
    return json{
        {"binary", true},
        {"content", ""},
        {"size", static_cast<int64_t>(bytes->size())},
        {"mtimeMs", stat_mtime_ms(st)},
        {"mimeType", mime_guess(*target)},
    };
  }
  return json{
      {"binary", false},
      {"content", *bytes},
      {"encoding", "utf8"},
      {"size", static_cast<int64_t>(bytes->size())},
      {"mtimeMs", stat_mtime_ms(st)},
      {"diskSignature", disk_signature_of_utf8(*bytes)},
      {"isUtf8", is_valid_utf8(*bytes)},
  };
}

json FilesService::read_chunk(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  int64_t offset = std::max<int64_t>(0, params.value("offset", int64_t{0}));
  size_t length = static_cast<size_t>(std::max<int64_t>(1, params.value("length", static_cast<int64_t>(kDefaultChunkBytes))));
  if (length > kMaxReadBytes) length = kMaxReadBytes;
  auto target = fs::resolve_confined_path(root, rel, false, false, true);
  if (!target) {
    return json{{"error", {{"code", "not_found"}, {"message", "File not found or outside root"}}}};
  }
  int fd = ::open(target->c_str(), O_RDONLY);
  if (fd < 0) return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  struct stat st {};
  if (::fstat(fd, &st) != 0 || !S_ISREG(st.st_mode)) {
    ::close(fd);
    return json{{"error", {{"code", "not_file"}, {"message", "Not a regular file"}}}};
  }
  std::string buf(length, '\0');
  ssize_t r = ::pread(fd, buf.data(), length, static_cast<off_t>(offset));
  ::close(fd);
  if (r < 0) return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  buf.resize(static_cast<size_t>(r));
  std::vector<uint8_t> raw(buf.begin(), buf.end());
  bool eof = offset + r >= static_cast<int64_t>(st.st_size);
  return json{
      {"data", crypto::base64_encode(raw)},
      {"offset", offset},
      {"bytesRead", static_cast<int64_t>(r)},
      {"size", static_cast<int64_t>(st.st_size)},
      {"eof", eof},
  };
}

json FilesService::write_if_unchanged(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  if (!params.contains("content") || !params["content"].is_string()) {
    return json{{"error", {{"code", "invalid_params"}, {"message", "Missing string content"}}}};
  }
  std::string new_content = params["content"].get<std::string>();
  std::string expected_sig;
  if (params.contains("expectedDiskSignature") && params["expectedDiskSignature"].is_string()) {
    expected_sig = params["expectedDiskSignature"].get<std::string>();
  } else if (params.contains("expectedSignature") && params["expectedSignature"].is_string()) {
    expected_sig = params["expectedSignature"].get<std::string>();
  }

  auto target = fs::resolve_confined_path(root, rel, true, false, true);
  if (!target) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Path escapes worktree root"}}}};
  }
  std::string path_key = fs::join_path(fs::realpath_safe(fs::parent_dir(*target)), fs::base_name(*target));
  auto path_mu = get_path_mutex(path_key);
  std::lock_guard<std::mutex> path_lk(*path_mu);

  struct stat st {};
  int lstat_rc = ::stat(target->c_str(), &st);
  if (lstat_rc != 0) {
    if (!expected_sig.empty()) {
      return json{{"ok", false}, {"diskConflict", "missing"}};
    }
    if (!fs::write_file_atomic(*target, new_content, 0644)) {
      return json{{"error", {{"code", "io_error"}, {"message", "Failed to write file"}}}};
    }
    return json{
        {"ok", true},
        {"unchanged", false},
        {"diskSignature", disk_signature_of_utf8(new_content)},
    };
  }

  auto ino_mu = get_inode_mutex(inode_key(st));
  std::lock_guard<std::mutex> ino_lk(*ino_mu);

  if (!S_ISREG(st.st_mode)) {
    return json{{"error", {{"code", "not_file"}, {"message", "Target is not a regular file"}}}};
  }

  if (!expected_sig.empty()) {
    uint64_t expected_utf16_len = 0;
    if (parse_expected_sig(expected_sig, expected_utf16_len)) {
      uint64_t sz = static_cast<uint64_t>(st.st_size);
      // Fast-fail UTF-8 byte length envelope check: 1..3 bytes per UTF-16 code unit (BMP/surrogate pairs fit 2..4 bytes = 1..2 UTF-16 units).
      if (sz < expected_utf16_len || sz > expected_utf16_len * 3) {
        return json{{"ok", false}, {"diskConflict", "changed"}};
      }
    }
  }

  auto existing = fs::read_file(*target);
  if (!existing) {
    return json{{"ok", false}, {"diskConflict", "missing"}};
  }
  if (!is_valid_utf8(*existing)) {
    return json{{"ok", false}, {"diskConflict", "not-utf8"}};
  }

  std::string current_sig = disk_signature_of_utf8(*existing);
  if (!expected_sig.empty() && current_sig != expected_sig) {
    return json{{"ok", false}, {"diskConflict", "changed"}, {"currentSignature", current_sig}};
  }
  if (*existing == new_content) {
    return json{{"ok", true}, {"unchanged", true}, {"diskSignature", current_sig}};
  }
  if (!fs::write_file_atomic(*target, new_content, st.st_mode & 0777)) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to write file atomically"}}}};
  }
  return json{
      {"ok", true},
      {"unchanged", false},
      {"diskSignature", disk_signature_of_utf8(new_content)},
  };
}

json FilesService::format_text(const json& params) {
  std::string content = params.value("content", "");
  std::string path = pick_rel(params);
  std::string formatted = simple_format_text(content, path);
  return json{{"content", formatted}, {"changed", formatted != content}};
}

json FilesService::create_file(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  std::string content = params.value("content", "");
  auto target = fs::resolve_confined_path(root, rel, true, false, false);
  if (!target) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Path escapes worktree root"}}}};
  }
  if (!fs::ensure_dir(fs::parent_dir(*target))) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to create parent directory"}}}};
  }
  int fd = ::open(target->c_str(), O_WRONLY | O_CREAT | O_EXCL, 0644);
  if (fd < 0) {
    return json{{"error", {{"code", errno == EEXIST ? "already_exists" : "io_error"},
                           {"message", std::strerror(errno)}}}};
  }
  size_t off = 0;
  while (off < content.size()) {
    ssize_t w = ::write(fd, content.data() + off, content.size() - off);
    if (w < 0) {
      if (errno == EINTR) continue;
      int e = errno;
      ::close(fd);
      ::unlink(target->c_str());
      return json{{"error", {{"code", "io_error"}, {"message", std::strerror(e)}}}};
    }
    off += static_cast<size_t>(w);
  }
  ::close(fd);
  return json{{"ok", true}, {"diskSignature", disk_signature_of_utf8(content)}};
}

json FilesService::create_dir(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  auto target = fs::resolve_confined_path(root, rel, true, false, false);
  if (!target) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Path escapes worktree root"}}}};
  }
  if (!fs::ensure_dir(*target, 0755)) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to create directory"}}}};
  }
  return json{{"ok", true}};
}

json FilesService::create_dir_no_clobber(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  auto target = fs::resolve_confined_path(root, rel, true, false, false);
  if (!target) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Path escapes worktree root"}}}};
  }
  if (!fs::ensure_dir(fs::parent_dir(*target))) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to create parent directory"}}}};
  }
  if (::mkdir(target->c_str(), 0755) != 0) {
    return json{{"error", {{"code", errno == EEXIST ? "already_exists" : "io_error"},
                           {"message", std::strerror(errno)}}}};
  }
  return json{{"ok", true}};
}

json FilesService::copy(const json& params) {
  std::string root = pick_root(params);
  std::string src_rel = params.value("sourcePath", params.value("from", ""));
  std::string dst_rel = params.value("destinationPath", params.value("to", ""));
  auto src = fs::resolve_confined_path(root, src_rel, false, false, false);
  auto dst = fs::resolve_confined_path(root, dst_rel, true, false, false);
  if (!src || !dst) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Invalid source or destination path"}}}};
  }
  std::string err;
  if (!copy_recursive(*src, *dst, err)) {
    return json{{"error", {{"code", "io_error"}, {"message", err}}}};
  }
  return json{{"ok", true}};
}

json FilesService::remove(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  auto target = fs::resolve_confined_path(root, rel, false, false, false);
  if (!target || *target == fs::realpath_safe(root)) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Cannot delete root or path outside root"}}}};
  }
  std::string err;
  if (!remove_recursive(*target, err)) {
    return json{{"error", {{"code", "io_error"}, {"message", err}}}};
  }
  return json{{"ok", true}};
}

json FilesService::rename(const json& params) {
  std::string root = pick_root(params);
  std::string src_rel = params.value("oldPath", params.value("from", ""));
  std::string dst_rel = params.value("newPath", params.value("to", ""));
  auto src = fs::resolve_confined_path(root, src_rel, false, false, false);
  auto dst = fs::resolve_confined_path(root, dst_rel, true, false, false);
  if (!src || !dst) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Invalid rename path"}}}};
  }
  if (!fs::ensure_dir(fs::parent_dir(*dst))) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to create destination parent"}}}};
  }
  if (::rename(src->c_str(), dst->c_str()) != 0) {
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  }
  return json{{"ok", true}};
}

json FilesService::list(const json& params) {
  std::string root = pick_root(params);
  std::string root_real = fs::realpath_safe(root);
  if (root_real.empty()) return json{{"files", json::array()}};
  size_t max_files = static_cast<size_t>(params.value("maxFiles", static_cast<int64_t>(kDefaultMaxListFiles)));
  bool include_hidden = params.value("includeHidden", true);
  bool include_ignored = params.value("includeIgnored", false);
  size_t max_depth = static_cast<size_t>(params.value("maxDepth", 24));
  std::vector<std::string> files;
  collect_files_walk(root_real, root_real, include_hidden, include_ignored, max_files, max_depth, 0, files);
  return json{{"files", files}, {"truncated", files.size() >= max_files}};
}

namespace {
std::set<std::string> path_filter(const json& params, const std::string& key) {
  std::set<std::string> paths;
  if (params.contains(key) && params[key].is_array()) {
    for (const auto& item : params[key]) {
      if (item.is_string()) paths.insert(item.get<std::string>());
    }
  }
  return paths;
}
}  // namespace

json FilesService::list_all(const json& params) {
  auto exclude = path_filter(params, "excludePaths");
  auto candidates = path_filter(params, "candidatePaths");
  auto limit = static_cast<size_t>(std::clamp(params.value("maxResults", kDefaultMaxListFiles), 0, kDefaultMaxListFiles));
  json paths = json::array();
  if (!limit || (params.contains("candidatePaths") && candidates.empty())) return paths;
  const auto listed = list(params);
  for (const auto& file : listed.at("files")) {
    auto rel = file.get<std::string>();
    if (exclude.contains(rel) || (!candidates.empty() && !candidates.contains(rel))) continue;
    paths.push_back(rel);
    if (paths.size() == limit) break;
  }
  return paths;
}

json FilesService::search_paths(const json& params) {
  static const std::set<std::string> binary{
      ".avif", ".bmp", ".gif", ".heic", ".ico", ".jpeg", ".jpg", ".mov", ".mp3", ".mp4", ".pdf",
      ".png", ".webp", ".zip"};
  auto query = to_lower(trim(params.value("query", "")));
  auto limit = static_cast<size_t>(std::clamp(params.value("limit", 100), 0, kDefaultMaxListFiles));
  auto exclude = path_filter(params, "excludePaths");
  auto worktree = params.value("worktree", "");
  if (worktree.starts_with("id:")) worktree.erase(0, 3);
  bool quick = params.value("mode", "") == "quick-open";
  json paths = json::array(), files = json::array();
  size_t count = 0;
  bool truncated = false;
  if (limit && (!query.empty() || !quick)) {
    auto listed = list(params);
    truncated = listed.value("truncated", false);
    for (const auto& file : listed.at("files")) {
      auto rel = file.get<std::string>();
      if (exclude.contains(rel) || to_lower(rel).find(query) == std::string::npos) continue;
      if (++count > limit) continue;
      auto path = std::filesystem::path(rel);
      paths.push_back(rel);
      files.push_back({{"relativePath", rel}, {"basename", path.filename().string()},
                       {"kind", binary.contains(to_lower(path.extension().string())) ? "binary" : "text"}});
    }
  }
  json result{{"worktree", worktree}, {"rootPath", pick_root(params)}, {"files", std::move(files)},
              {"paths", std::move(paths)}, {"totalCount", count}, {"truncated", truncated || count > limit}};
  if (quick) result["quickOpenSearchVersion"] = 0;
  return result;
}

json FilesService::search(const json& params, std::atomic<bool>* cancel) {
  std::string root = pick_root(params);
  std::string query = params.value("query", "");
  if (query.empty() || root.empty()) {
    return json{{"matches", json::array()}, {"truncated", false}};
  }
  std::string root_real = fs::realpath_safe(root);
  bool case_sensitive = params.value("caseSensitive", false);
  bool regex = params.value("regex", false);
  bool whole_word = params.value("wholeWord", false);
  int max_results = params.value("maxResults", kDefaultMaxSearchResults);
  if (max_results <= 0) max_results = kDefaultMaxSearchResults;
  int timeout_ms = params.value("timeoutMs", 15000);

  proc::ExecOptions opts;
  opts.cwd = root_real;
  opts.timeout_ms = timeout_ms;
  opts.max_output_bytes = 32 * 1024 * 1024;
  opts.cancel = cancel;

  std::string rg = proc::find_executable_in_path("rg", {"/opt/homebrew/bin", "/usr/local/bin"});
  json matches = json::array();
  bool truncated = false;

  if (!rg.empty()) {
    std::vector<std::string> args = {
        "--no-config", "--json", "--hidden", "--max-filesize", "5M",
    };
    if (!case_sensitive) args.push_back("-i");
    if (!regex) args.push_back("-F");
    if (whole_word) args.push_back("-w");
    if (params.contains("includeGlobs") && params["includeGlobs"].is_array()) {
      for (const auto& g : params["includeGlobs"]) {
        if (g.is_string() && !g.get<std::string>().empty()) {
          args.push_back("--glob");
          args.push_back(g.get<std::string>());
        }
      }
    }
    if (params.contains("excludeGlobs") && params["excludeGlobs"].is_array()) {
      for (const auto& g : params["excludeGlobs"]) {
        if (g.is_string() && !g.get<std::string>().empty()) {
          args.push_back("--glob");
          args.push_back("!" + g.get<std::string>());
        }
      }
    }
    // --glob !{.git,.jj} MUST be last so user globs cannot re-include VCS internals.
    args.push_back("--glob");
    args.push_back("!{.git,.jj}");
    args.push_back("--");
    args.push_back(query);
    args.push_back(".");

    auto res = proc::run_sync(rg, args, opts);
    if (res.cancelled) {
      return json{{"matches", json::array()}, {"cancelled", true}, {"truncated", false}};
    }
    std::istringstream iss(res.stdout_data);
    std::string line;
    while (std::getline(iss, line)) {
      if (line.empty()) continue;
      json obj = json::parse(line, nullptr, false);
      if (obj.is_discarded() || obj.value("type", "") != "match") continue;
      const auto& data = obj["data"];
      std::string path = data["path"].value("text", "");
      if (path.rfind("./", 0) == 0) path = path.substr(2);
      int line_no = data.value("line_number", 0);
      std::string text = data["lines"].value("text", "");
      if (!text.empty() && text.back() == '\n') text.pop_back();
      int col = 0;
      if (data.contains("submatches") && data["submatches"].is_array() && !data["submatches"].empty()) {
        col = data["submatches"][0].value("start", 0);
      }
      matches.push_back(json{
          {"path", path},
          {"line", line_no},
          {"column", col},
          {"text", text},
      });
      if (static_cast<int>(matches.size()) >= max_results) {
        truncated = true;
        break;
      }
    }
    return json{{"matches", matches}, {"truncated", truncated}, {"engine", "rg"}};
  }

  std::string git = proc::find_executable_in_path("git", {"/opt/homebrew/bin", "/usr/local/bin"});
  if (!git.empty()) {
    std::vector<std::string> args = {"grep", "-n", "-I", "--full-name"};
    if (!case_sensitive) args.push_back("-i");
    if (!regex) args.push_back("-F");
    if (whole_word) args.push_back("-w");
    args.push_back("-e");
    args.push_back(query);
    auto res = proc::run_sync(git, args, opts);
    std::istringstream iss(res.stdout_data);
    std::string line;
    while (std::getline(iss, line)) {
      auto c1 = line.find(':');
      if (c1 == std::string::npos) continue;
      auto c2 = line.find(':', c1 + 1);
      if (c2 == std::string::npos) continue;
      int line_no = 0;
      try {
        line_no = std::stoi(line.substr(c1 + 1, c2 - c1 - 1));
      } catch (...) {
        continue;
      }
      matches.push_back(json{
          {"path", line.substr(0, c1)},
          {"line", line_no},
          {"column", 0},
          {"text", line.substr(c2 + 1)},
      });
      if (static_cast<int>(matches.size()) >= max_results) {
        truncated = true;
        break;
      }
    }
    return json{{"matches", matches}, {"truncated", truncated}, {"engine", "git-grep"}};
  }

  return json{{"error", {{"code", "ripgrep_missing"}, {"message", "Neither rg nor git available"}}}};
}

json FilesService::browse_server_dir(const json& params) {
  std::string dir_path = params.value("path", fs::home_dir());
  if (dir_path.empty()) dir_path = fs::home_dir();
  if (dir_path == "~") dir_path = fs::home_dir();
  else if (dir_path.starts_with("~/")) dir_path = fs::join_path(fs::home_dir(), dir_path.substr(2));
  std::string real = fs::realpath_safe(dir_path);
  if (real.empty()) {
    return json{{"error", {{"code", "not_found"}, {"message", "Directory does not exist"}}}};
  }
  DIR* dir = ::opendir(real.c_str());
  if (!dir) {
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  }
  json entries = json::array();
  while (struct dirent* ent = ::readdir(dir)) {
    std::string name(ent->d_name);
    if (name == "." || name == "..") continue;
    if (!params.value("includeHidden", false) && !name.empty() && name[0] == '.') continue;
    std::string full = fs::join_path(real, name);
    struct stat st {};
    if (::stat(full.c_str(), &st) != 0) continue;
    if (!S_ISDIR(st.st_mode) && !params.value("includeFiles", false)) continue;
    entries.push_back(json{
        {"name", name},
        {"path", full},
        {"isDirectory", S_ISDIR(st.st_mode)},
    });
  }
  ::closedir(dir);
  std::sort(entries.begin(), entries.end(), [](const json& a, const json& b) {
    return to_lower(a.value("name", "")) < to_lower(b.value("name", ""));
  });
  return json{
      {"path", real},
      {"parentPath", real == "/" ? json(nullptr) : json(fs::parent_dir(real))},
      {"entries", entries},
  };
}

json FilesService::paths_exist(const json& params) {
  std::string root = pick_root(params);
  json existing = json::array();
  if (params.contains("paths") && params["paths"].is_array()) {
    for (const auto& pv : params["paths"]) {
      if (!pv.is_string()) continue;
      std::string p = pv.get<std::string>();
      auto resolved = root.empty() ? std::optional<std::string>(p)
                                   : fs::resolve_confined_path(root, p, false, true, true);
      if (resolved && fs::path_exists(*resolved)) {
        existing.push_back(p);
      }
    }
  }
  return json{{"existing", existing}};
}

json FilesService::resolve_terminal_path(const json& params) {
  std::string root = pick_root(params);
  std::string raw = params.value("path", pick_rel(params));
  if (raw.empty()) return json{{"resolved", nullptr}};
  std::string candidate = raw;
  if (candidate.starts_with("~/")) candidate = fs::join_path(fs::home_dir(), candidate.substr(2));
  else if (!candidate.empty() && candidate[0] != '/' && !root.empty()) {
    candidate = fs::join_path(root, candidate);
  }
  std::string real = fs::realpath_safe(candidate);
  if (real.empty()) return json{{"resolved", nullptr}, {"exists", false}};
  return json{{"resolved", real}, {"exists", true}, {"isDirectory", fs::is_directory(real)}};
}

json FilesService::upload_begin(const json& params) {
  std::string root = pick_root(params);
  std::string rel = pick_rel(params);
  auto target = fs::resolve_confined_path(root, rel, true, false, false);
  if (!target) {
    return json{{"error", {{"code", "invalid_path"}, {"message", "Path escapes worktree root"}}}};
  }
  if (!fs::ensure_dir(fs::parent_dir(*target))) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to create parent directory"}}}};
  }
  std::string id = generate_uuid_v4();
  std::string tmp = *target + ".sunshine-upload-" + id;
  int fd = ::open(tmp.c_str(), O_WRONLY | O_CREAT | O_EXCL, 0600);
  if (fd < 0) {
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
  }
  std::lock_guard<std::mutex> lk(uploads_mu_);
  uploads_[id] = StagedUpload{id, *target, tmp, root, fd, 0, now_epoch_ms()};
  return json{{"uploadId", id}, {"offset", 0}};
}

json FilesService::save_chunk(const json& params) {
  std::string id = params.value("uploadId", "");
  std::string b64 = params.value("data", params.value("chunk", ""));
  auto raw = crypto::base64_decode(b64);
  if (!raw) {
    return json{{"error", {{"code", "invalid_base64"}, {"message", "Chunk is not valid base64"}}}};
  }
  std::lock_guard<std::mutex> lk(uploads_mu_);
  auto it = uploads_.find(id);
  if (it == uploads_.end()) {
    return json{{"error", {{"code", "not_found"}, {"message", "Upload session not found"}}}};
  }
  if (params.contains("offset") && params["offset"].is_number_unsigned()) {
    if (params["offset"].get<uint64_t>() != it->second.bytes_written) {
      return json{{"error", {{"code", "offset_mismatch"}, {"message", "Upload offset mismatch"}}}};
    }
  }
  size_t off = 0;
  while (off < raw->size()) {
    ssize_t w = ::write(it->second.fd, raw->data() + off, raw->size() - off);
    if (w < 0) {
      if (errno == EINTR) continue;
      return json{{"error", {{"code", "io_error"}, {"message", std::strerror(errno)}}}};
    }
    off += static_cast<size_t>(w);
  }
  it->second.bytes_written += raw->size();
  return json{{"ok", true}, {"offset", it->second.bytes_written}};
}

json FilesService::upload_commit(const json& params) {
  std::string id = params.value("uploadId", "");
  StagedUpload u;
  {
    std::lock_guard<std::mutex> lk(uploads_mu_);
    auto it = uploads_.find(id);
    if (it == uploads_.end()) {
      return json{{"error", {{"code", "not_found"}, {"message", "Upload session not found"}}}};
    }
    u = std::move(it->second);
    uploads_.erase(it);
  }
  ::fsync(u.fd);
  ::close(u.fd);
  if (::chmod(u.temp_path.c_str(), 0644) != 0 || ::rename(u.temp_path.c_str(), u.target_path.c_str()) != 0) {
    int e = errno;
    ::unlink(u.temp_path.c_str());
    return json{{"error", {{"code", "io_error"}, {"message", std::strerror(e)}}}};
  }
  return json{{"ok", true}, {"bytesWritten", u.bytes_written}};
}

json FilesService::save_abort(const json& params) {
  std::string id = params.value("uploadId", "");
  std::lock_guard<std::mutex> lk(uploads_mu_);
  auto it = uploads_.find(id);
  if (it == uploads_.end()) return json{{"ok", true}};
  if (it->second.fd >= 0) ::close(it->second.fd);
  if (!it->second.temp_path.empty()) ::unlink(it->second.temp_path.c_str());
  uploads_.erase(it);
  return json{{"ok", true}};
}

std::string FilesService::start_watch(const std::string& root_path,
                                      const std::vector<std::string>& paths,
                                      std::function<void(const json&)> on_event,
                                      std::string& err) {
  std::string root_real = fs::realpath_safe(root_path);
  if (root_real.empty()) {
    err = "watch root does not exist";
    return "";
  }
  auto h = std::make_unique<WatchHandle>();
  h->id = generate_uuid_v4();
  h->root_path = root_real;
  if (::pipe(h->wake_fd) != 0) {
    err = std::strerror(errno);
    return "";
  }
  ::fcntl(h->wake_fd[0], F_SETFL, O_NONBLOCK);
  ::fcntl(h->wake_fd[1], F_SETFL, O_NONBLOCK);
  WatchHandle* raw = h.get();
  std::string watch_id = h->id;

  std::vector<std::string> targets;
  if (paths.empty()) {
    targets.push_back(root_real);
  } else {
    for (const auto& p : paths) {
      auto resolved = fs::resolve_confined_path(root_real, p, false, false, true);
      if (resolved) targets.push_back(*resolved);
    }
    if (targets.empty()) targets.push_back(root_real);
  }

  h->worker = std::thread([raw, targets, on_event, watch_id]() {
#ifdef __linux__
    int ifd = ::inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
    if (ifd < 0) return;
    std::map<int, std::string> wd_to_path;
    uint32_t mask = IN_CREATE | IN_DELETE | IN_MODIFY | IN_MOVED_FROM | IN_MOVED_TO | IN_ATTRIB | IN_CLOSE_WRITE;
    for (const auto& t : targets) {
      int wd = ::inotify_add_watch(ifd, t.c_str(), mask);
      if (wd >= 0) wd_to_path[wd] = t;
    }
    char buf[16384];
    while (!raw->stop.load()) {
      struct pollfd pfds[2] = {{ifd, POLLIN, 0}, {raw->wake_fd[0], POLLIN, 0}};
      int rc = ::poll(pfds, 2, -1);
      if (rc <= 0 || raw->stop.load()) break;
      if (pfds[0].revents & POLLIN) {
        ssize_t n = ::read(ifd, buf, sizeof(buf));
        if (n <= 0) continue;
        size_t off = 0;
        json changed = json::array();
        while (off + sizeof(struct inotify_event) <= static_cast<size_t>(n)) {
          auto* ev = reinterpret_cast<struct inotify_event*>(buf + off);
          auto it = wd_to_path.find(ev->wd);
          if (it != wd_to_path.end()) {
            std::string p = ev->len > 0 ? fs::join_path(it->second, ev->name) : it->second;
            changed.push_back(make_rel_path(raw->root_path, p));
          }
          off += sizeof(struct inotify_event) + ev->len;
        }
        if (!changed.empty() && on_event) {
          on_event(json{{"watchId", watch_id}, {"paths", changed}});
        }
      }
    }
    ::close(ifd);
#elif defined(__APPLE__)
    int kq = ::kqueue();
    if (kq < 0) return;
    std::vector<int> fds;
    std::vector<struct kevent> changes;
    struct kevent wake_ev {};
    EV_SET(&wake_ev, raw->wake_fd[0], EVFILT_READ, EV_ADD | EV_ENABLE, 0, 0, nullptr);
    changes.push_back(wake_ev);
    for (const auto& t : targets) {
      int fd = ::open(t.c_str(), O_EVTONLY);
      if (fd >= 0) {
        fds.push_back(fd);
        struct kevent ev {};
        EV_SET(&ev, fd, EVFILT_VNODE, EV_ADD | EV_ENABLE | EV_CLEAR,
               NOTE_WRITE | NOTE_DELETE | NOTE_RENAME | NOTE_ATTRIB | NOTE_EXTEND,
               0, const_cast<char*>(t.c_str()));
        changes.push_back(ev);
      }
    }
    ::kevent(kq, changes.data(), static_cast<int>(changes.size()), nullptr, 0, nullptr);
    struct kevent events[32];
    while (!raw->stop.load()) {
      int n = ::kevent(kq, nullptr, 0, events, 32, nullptr);
      if (n <= 0 || raw->stop.load()) break;
      json changed = json::array();
      for (int i = 0; i < n; ++i) {
        if (static_cast<int>(events[i].ident) == raw->wake_fd[0]) return;
        if (events[i].udata) {
          changed.push_back(make_rel_path(raw->root_path, static_cast<const char*>(events[i].udata)));
        }
      }
      if (!changed.empty() && on_event) {
        on_event(json{{"watchId", watch_id}, {"paths", changed}});
      }
    }
    for (int fd : fds) ::close(fd);
    ::close(kq);
#endif
  });

  std::lock_guard<std::mutex> lk(watches_mu_);
  watches_[watch_id] = std::move(h);
  return watch_id;
}

void FilesService::stop_watch(const std::string& watch_id) {
  std::unique_ptr<WatchHandle> h;
  {
    std::lock_guard<std::mutex> lk(watches_mu_);
    auto it = watches_.find(watch_id);
    if (it == watches_.end()) return;
    h = std::move(it->second);
    watches_.erase(it);
  }
  h->stop.store(true);
  char b = 1;
  (void)::write(h->wake_fd[1], &b, 1);
  if (h->worker.joinable()) h->worker.join();
  ::close(h->wake_fd[0]);
  ::close(h->wake_fd[1]);
}

void FilesService::stop_all_watches() {
  std::vector<std::string> ids;
  {
    std::lock_guard<std::mutex> lk(watches_mu_);
    for (const auto& [id, _] : watches_) ids.push_back(id);
  }
  for (const auto& id : ids) stop_watch(id);
}

}  // namespace sunshine::services
