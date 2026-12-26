#pragma once

#include <sys/stat.h>

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

namespace sunshine::fs {

std::string home_dir();
std::string default_profile_dir();
std::string default_projects_dir();

bool ensure_dir(const std::string& path, mode_t mode = 0755);
bool write_file_atomic(const std::string& path, std::string_view content, mode_t mode = 0644);
bool write_secure_file_atomic(const std::string& path, std::string_view content);
std::optional<std::string> read_file(const std::string& path, size_t max_bytes = 0);
bool path_exists(const std::string& path);
bool is_regular_file(const std::string& path);
bool is_directory(const std::string& path);
bool is_executable(const std::string& path);
bool is_trusted_private_dir(const std::string& path);

std::string realpath_safe(const std::string& path);
std::string join_path(std::string_view a, std::string_view b);
std::string parent_dir(std::string_view path);
std::string base_name(std::string_view path);
std::string normalize_lexical(std::string_view path);

// Checks that target resolves strictly inside root (up to 40 symlink hops) and is not .git.
std::optional<std::string> resolve_confined_path(const std::string& root,
                                                 const std::string& relative_path,
                                                 bool allow_missing_leaf = false,
                                                 bool allow_dot_git = false,
                                                 bool follow_final_symlink = true);

// Returns "${st_dev}:${st_ino}:${birthtimeNs}" via lstat (or stat if follow=true).
std::optional<std::string> file_identity(const std::string& path, bool follow = false);
// Recursive sorted-tree SHA-256 revision matching desktop-file-revision.ts.
std::optional<std::string> file_revision(const std::string& path);

// Exclusive non-blocking flock lock; returns fd >= 0, -2 if already locked, -1 on error.
int try_acquire_instance_lock(const std::string& lock_path);
void release_instance_lock(int fd);

}  // namespace sunshine::fs
