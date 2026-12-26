#include "common/fs_atomic.hpp"

#include "common/brand.hpp"
#include "common/json_canon.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pwd.h>
#include <sys/file.h>
#include <unistd.h>

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <vector>

namespace sunshine::fs {

namespace {

#if defined(__APPLE__)
int64_t stat_birthtime_ns(const struct stat& st) {
  return int64_t(st.st_birthtimespec.tv_sec) * 1000000000LL + int64_t(st.st_birthtimespec.tv_nsec);
}
#endif

int64_t stat_mtime_ns(const struct stat& st) {
#if defined(__APPLE__)
  return int64_t(st.st_mtimespec.tv_sec) * 1000000000LL + int64_t(st.st_mtimespec.tv_nsec);
#else
  return int64_t(st.st_mtim.tv_sec) * 1000000000LL + int64_t(st.st_mtim.tv_nsec);
#endif
}

std::string identity_from_stat(const struct stat& st) {
#if defined(__APPLE__)
  return std::to_string(static_cast<unsigned long long>(st.st_dev)) + ":" +
         std::to_string(static_cast<unsigned long long>(st.st_ino)) + ":" +
         std::to_string(static_cast<long long>(stat_birthtime_ns(st)));
#else
  return std::to_string(static_cast<unsigned long long>(st.st_dev)) + ":" +
         std::to_string(static_cast<unsigned long long>(st.st_ino));
#endif
}

bool contains_dot_git_segment(std::string_view rel) {
  size_t i = 0;
  while (i < rel.size()) {
    size_t slash = rel.find('/', i);
    std::string_view seg = (slash == std::string_view::npos) ? rel.substr(i) : rel.substr(i, slash - i);
    if (seg == ".git") return true;
    if (slash == std::string_view::npos) break;
    i = slash + 1;
  }
  return false;
}

bool is_inside_root(const std::string& candidate, const std::string& root) {
  if (candidate == root) return false;
  if (root == "/") return candidate.size() > 1 && candidate[0] == '/';
  return candidate.size() > root.size() && candidate.compare(0, root.size(), root) == 0 &&
         candidate[root.size()] == '/';
}

void hash_revision_node(const std::string& path, const std::string& name, std::string& acc) {
  struct stat st{};
  if (lstat(path.c_str(), &st) != 0) return;
  std::string id = identity_from_stat(st);
  if (S_ISDIR(st.st_mode)) {
    std::string stamp = id + ":" + std::to_string(static_cast<unsigned long>(st.st_mode));
    acc.append(json::array({name, stamp}).dump());
    DIR* dir = opendir(path.c_str());
    if (!dir) return;
    std::vector<std::string> children;
    while (struct dirent* ent = readdir(dir)) {
      std::string_view n(ent->d_name);
      if (n == "." || n == "..") continue;
      children.emplace_back(n);
    }
    closedir(dir);
    std::sort(children.begin(), children.end());
    for (const auto& child : children) {
      hash_revision_node(join_path(path, child), child, acc);
    }
    acc.push_back(']');
    struct stat after{};
    if (lstat(path.c_str(), &after) == 0 && identity_from_stat(after) != id) {
      acc.append("!swapped!");
    }
  } else {
    std::string stamp = id + ":" + std::to_string(static_cast<unsigned long>(st.st_mode)) + ":" +
                        std::to_string(static_cast<long long>(stat_mtime_ns(st))) + ":" +
                        std::to_string(static_cast<long long>(st.st_size));
    acc.append(json::array({name, stamp}).dump());
  }
}

}  // namespace

std::string home_dir() {
  if (const char* env = std::getenv("HOME"); env && *env) {
    return std::string(env);
  }
  struct passwd pw{};
  struct passwd* res = nullptr;
  char buf[4096];
  if (getpwuid_r(getuid(), &pw, buf, sizeof(buf), &res) == 0 && res && res->pw_dir) {
    return std::string(res->pw_dir);
  }
  return "/tmp";
}

std::string default_profile_dir() {
  for (const char* var : {"SUNSHINE_USER_DATA", "SUNSHINE_USER_DATA_PATH", "ORCA_USER_DATA", "ORCA_USER_DATA_PATH"}) {
    if (const char* env = std::getenv(var); env && *env) {
      return normalize_lexical(env);
    }
  }
  return join_path(home_dir(), brand::kDefaultProfileDirName);
}

std::string default_projects_dir() {
  return join_path(join_path(home_dir(), "sunshine"), "projects");
}

bool ensure_dir(const std::string& path, mode_t mode) {
  if (path.empty()) return false;
  struct stat st{};
  if (stat(path.c_str(), &st) == 0) {
    return S_ISDIR(st.st_mode);
  }
  std::string norm = normalize_lexical(path);
  size_t pos = 0;
  while (pos < norm.size()) {
    size_t slash = norm.find('/', pos + 1);
    std::string part = (slash == std::string::npos) ? norm : norm.substr(0, slash);
    if (!part.empty() && part != "/") {
      if (mkdir(part.c_str(), mode) != 0 && errno != EEXIST) {
        return false;
      }
    }
    if (slash == std::string::npos) break;
    pos = slash;
  }
  return stat(norm.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

bool write_file_atomic(const std::string& path, std::string_view content, mode_t mode) {
  std::string dir = parent_dir(path);
  if (!dir.empty() && !ensure_dir(dir, 0755)) return false;
  std::string tmp = path + ".tmp." + std::to_string(getpid()) + "." + generate_uuid_v4();
  int fd = open(tmp.c_str(), O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, mode);
  if (fd < 0) return false;
  size_t off = 0;
  while (off < content.size()) {
    ssize_t n = write(fd, content.data() + off, content.size() - off);
    if (n < 0) {
      if (errno == EINTR) continue;
      close(fd);
      unlink(tmp.c_str());
      return false;
    }
    off += static_cast<size_t>(n);
  }
  fchmod(fd, mode);
  fsync(fd);
  if (close(fd) != 0) {
    unlink(tmp.c_str());
    return false;
  }
  if (rename(tmp.c_str(), path.c_str()) != 0) {
    unlink(tmp.c_str());
    return false;
  }
  return true;
}

bool write_secure_file_atomic(const std::string& path, std::string_view content) {
  std::string dir = parent_dir(path);
  if (!dir.empty()) ensure_dir(dir, 0700);
  return write_file_atomic(path, content, 0600);
}

std::optional<std::string> read_file(const std::string& path, size_t max_bytes) {
  int fd = open(path.c_str(), O_RDONLY | O_CLOEXEC);
  if (fd < 0) return std::nullopt;
  struct stat st{};
  if (fstat(fd, &st) != 0 || S_ISDIR(st.st_mode)) {
    close(fd);
    return std::nullopt;
  }
  std::string out;
  if (st.st_size > 0 && (max_bytes == 0 || static_cast<size_t>(st.st_size) <= max_bytes)) {
    out.reserve(static_cast<size_t>(st.st_size));
  }
  char buf[16384];
  while (true) {
    size_t want = sizeof(buf);
    if (max_bytes > 0) {
      if (out.size() >= max_bytes) break;
      want = std::min(want, max_bytes - out.size());
    }
    ssize_t n = read(fd, buf, want);
    if (n > 0) {
      out.append(buf, static_cast<size_t>(n));
    } else if (n == 0) {
      break;
    } else if (errno == EINTR) {
      continue;
    } else {
      close(fd);
      return std::nullopt;
    }
  }
  close(fd);
  return out;
}

bool path_exists(const std::string& path) {
  struct stat st{};
  return lstat(path.c_str(), &st) == 0;
}

bool is_regular_file(const std::string& path) {
  struct stat st{};
  return stat(path.c_str(), &st) == 0 && S_ISREG(st.st_mode);
}

bool is_directory(const std::string& path) {
  struct stat st{};
  return stat(path.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

bool is_executable(const std::string& path) {
  return is_regular_file(path) && access(path.c_str(), X_OK) == 0;
}

bool is_trusted_private_dir(const std::string& path) {
  struct stat st{};
  if (lstat(path.c_str(), &st) != 0 || !S_ISDIR(st.st_mode)) return false;
  if (st.st_uid != geteuid()) return false;
  return (st.st_mode & 0022) == 0;
}

std::string realpath_safe(const std::string& path) {
  char buf[PATH_MAX];
  if (realpath(path.c_str(), buf) != nullptr) {
    return std::string(buf);
  }
  return normalize_lexical(path);
}

std::string join_path(std::string_view a, std::string_view b) {
  if (b.empty()) return std::string(a);
  if (b.front() == '/') return std::string(b);
  if (a.empty()) return std::string(b);
  std::string out(a);
  if (out.back() != '/') out.push_back('/');
  out.append(b);
  return out;
}

std::string parent_dir(std::string_view path) {
  while (path.size() > 1 && path.back() == '/') path.remove_suffix(1);
  size_t slash = path.rfind('/');
  if (slash == std::string_view::npos) return ".";
  if (slash == 0) return "/";
  return std::string(path.substr(0, slash));
}

std::string base_name(std::string_view path) {
  while (path.size() > 1 && path.back() == '/') path.remove_suffix(1);
  size_t slash = path.rfind('/');
  if (slash == std::string_view::npos) return std::string(path);
  return std::string(path.substr(slash + 1));
}

std::string normalize_lexical(std::string_view path) {
  if (path.empty()) return "";
  bool abs = path.front() == '/';
  std::vector<std::string_view> parts;
  size_t i = 0;
  while (i < path.size()) {
    while (i < path.size() && path[i] == '/') ++i;
    if (i >= path.size()) break;
    size_t j = path.find('/', i);
    std::string_view seg = (j == std::string_view::npos) ? path.substr(i) : path.substr(i, j - i);
    if (seg == ".") {
      // skip
    } else if (seg == "..") {
      if (!parts.empty() && parts.back() != "..") {
        parts.pop_back();
      } else if (!abs) {
        parts.push_back(seg);
      }
    } else {
      parts.push_back(seg);
    }
    if (j == std::string_view::npos) break;
    i = j + 1;
  }
  std::string out = abs ? "/" : "";
  for (size_t k = 0; k < parts.size(); ++k) {
    if (k > 0) out.push_back('/');
    out.append(parts[k]);
  }
  return out.empty() ? (abs ? "/" : ".") : out;
}

std::optional<std::string> resolve_confined_path(const std::string& root,
                                                 const std::string& relative_path,
                                                 bool allow_missing_leaf,
                                                 bool allow_dot_git,
                                                 bool follow_final_symlink) {
  if (relative_path.empty() || relative_path.find('\0') != std::string::npos) return std::nullopt;
  if (relative_path.front() == '/') return std::nullopt;
  char root_buf[PATH_MAX];
  if (realpath(root.c_str(), root_buf) == nullptr) return std::nullopt;
  std::string canon_root(root_buf);

  std::string norm_rel = normalize_lexical(relative_path);
  if (norm_rel == "." || norm_rel == ".." || norm_rel.rfind("../", 0) == 0) {
    return std::nullopt;
  }
  if (!allow_dot_git && contains_dot_git_segment(norm_rel)) {
    return std::nullopt;
  }

  std::string joined = join_path(canon_root, norm_rel);
  if (follow_final_symlink) {
    char resolved[PATH_MAX];
    if (realpath(joined.c_str(), resolved) != nullptr) {
      std::string cand(resolved);
      if (!is_inside_root(cand, canon_root)) return std::nullopt;
      std::string rel_after = cand.substr(canon_root.size() + 1);
      if (!allow_dot_git && contains_dot_git_segment(rel_after)) return std::nullopt;
      return cand;
    }
    if (!allow_missing_leaf || (errno != ENOENT && errno != ENOTDIR)) return std::nullopt;
  }

  // Validate parent directory strictly inside root without following final symlink.
  std::string parent = parent_dir(joined);
  std::string leaf = base_name(joined);
  if (leaf == "." || leaf == ".." || leaf.empty()) return std::nullopt;
  char parent_real[PATH_MAX];
  if (realpath(parent.c_str(), parent_real) == nullptr) return std::nullopt;
  std::string p_str(parent_real);
  if (p_str != canon_root && !is_inside_root(p_str, canon_root)) return std::nullopt;
  std::string final_cand = join_path(p_str, leaf);
  if (!is_inside_root(final_cand, canon_root)) return std::nullopt;
  std::string rel_final = final_cand.substr(canon_root.size() + 1);
  if (!allow_dot_git && contains_dot_git_segment(rel_final)) return std::nullopt;
  return final_cand;
}

std::optional<std::string> file_identity(const std::string& path, bool follow) {
  struct stat st{};
  int rc = follow ? stat(path.c_str(), &st) : lstat(path.c_str(), &st);
  if (rc != 0) return std::nullopt;
  return identity_from_stat(st);
}

std::optional<std::string> file_revision(const std::string& path) {
  struct stat st{};
  if (lstat(path.c_str(), &st) != 0) return std::nullopt;
  std::string acc;
  hash_revision_node(path, base_name(path), acc);
  return crypto::sha256_hex(acc);
}

int try_acquire_instance_lock(const std::string& lock_path) {
  std::string dir = parent_dir(lock_path);
  if (!dir.empty()) ensure_dir(dir, 0700);
  int fd = open(lock_path.c_str(), O_RDWR | O_CREAT | O_CLOEXEC, 0600);
  if (fd < 0) return -1;
  if (flock(fd, LOCK_EX | LOCK_NB) != 0) {
    int err = errno;
    close(fd);
    return (err == EWOULDBLOCK || err == EAGAIN) ? -2 : -1;
  }
  ftruncate(fd, 0);
  std::string pid_line = std::to_string(getpid()) + "\n";
  write(fd, pid_line.data(), pid_line.size());
  return fd;
}

void release_instance_lock(int fd) {
  if (fd >= 0) {
    flock(fd, LOCK_UN);
    close(fd);
  }
}

}  // namespace sunshine::fs
