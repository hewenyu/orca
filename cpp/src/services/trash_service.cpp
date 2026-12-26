#include "services/trash_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cstdio>
#include <cstring>
#include <iomanip>
#include <sstream>

namespace sunshine::services {
namespace {

std::string url_encode_path(std::string_view p) {
  std::ostringstream oss;
  for (unsigned char c : p) {
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
        c == '/' || c == '-' || c == '_' || c == '.' || c == '~') {
      oss << static_cast<char>(c);
    } else {
      oss << '%' << std::uppercase << std::hex << std::setw(2) << std::setfill('0')
          << static_cast<int>(c) << std::nouppercase << std::dec;
    }
  }
  return oss.str();
}

std::string xdg_trash_dir() {
  const char* xdg = std::getenv("XDG_DATA_HOME");
  std::string base = (xdg && xdg[0] != '\0') ? std::string(xdg) : fs::join_path(fs::home_dir(), ".local/share");
  return fs::join_path(base, "Trash");
}

bool check_tree_readable(const std::string& path, std::string& err) {
  struct stat lst {};
  if (::lstat(path.c_str(), &lst) != 0) {
    err = std::strerror(errno);
    return false;
  }
  if (S_ISLNK(lst.st_mode) || !S_ISDIR(lst.st_mode)) return true;
  DIR* dir = ::opendir(path.c_str());
  if (!dir) {
    err = "Directory not readable: " + std::string(std::strerror(errno));
    return false;
  }
  while (struct dirent* ent = ::readdir(dir)) {
    std::string n(ent->d_name);
    if (n == "." || n == "..") continue;
    if (!check_tree_readable(fs::join_path(path, n), err)) {
      ::closedir(dir);
      return false;
    }
  }
  ::closedir(dir);
  return true;
}

bool rename_no_clobber(const std::string& src, const std::string& dst, std::string& err) {
  struct stat st {};
  if (::lstat(dst.c_str(), &st) == 0) {
    err = "destination already exists";
    return false;
  }
  if (::rename(src.c_str(), dst.c_str()) != 0) {
    err = std::strerror(errno);
    return false;
  }
  return true;
}

}  // namespace

void TrashService::remember_record(const TrashRecord& rec) {
  std::lock_guard<std::mutex> lk(mu_);
  if (records_.count(rec.token)) {
    lru_.remove(rec.token);
  } else if (records_.size() >= kMaxRecords && !lru_.empty()) {
    records_.erase(lru_.back());
    lru_.pop_back();
  }
  records_[rec.token] = rec;
  lru_.push_front(rec.token);
}

bool TrashService::lookup_record(const std::string& token, TrashRecord& out) {
  std::lock_guard<std::mutex> lk(mu_);
  auto it = records_.find(token);
  if (it == records_.end()) return false;
  out = it->second;
  return true;
}

json TrashService::file_operation(const json& params) {
  json action = params.contains("action") && params["action"].is_object() ? params["action"] : json::object();
  std::string op;
  if (action.contains("kind") && action["kind"].is_string()) {
    op = action["kind"].get<std::string>();
  } else if (params.contains("operation") && params["operation"].is_string()) {
    op = params["operation"].get<std::string>();
  } else if (params.contains("action") && params["action"].is_string()) {
    op = params["action"].get<std::string>();
  }
  std::string root = params.value("rootPath", params.value("worktreePath", ""));
  std::string root_real = fs::realpath_safe(root);
  if (root_real.empty()) {
    return json{{"error", {{"code", "invalid_root"}, {"message", "Worktree root does not exist"}}}};
  }
  if (params.value("expectedExecutionHostId", "local") != "local") {
    return json{{"error", {{"code", "phase1_surface_disabled"}, {"message", "Only local host is supported"}}}};
  }
  std::string rel = params.value("relativePath", params.value("path", ""));

  if (op == "inspect") {
    auto target = fs::resolve_confined_path(root_real, rel, false, false, false);
    if (!target || *target == root_real) {
      return json{{"error", {{"code", "invalid_path"}, {"message", "Path outside worktree or is root"}}}};
    }
    struct stat st {};
    if (::lstat(target->c_str(), &st) != 0) {
      return json{{"exists", false}};
    }
    auto id = fs::file_identity(*target, false);
    auto rev = fs::file_revision(*target);
    return json{
        {"exists", true},
        {"isDirectory", S_ISDIR(st.st_mode)},
        {"isSymlink", S_ISLNK(st.st_mode)},
        {"size", static_cast<int64_t>(st.st_size)},
        {"identity", id ? json(*id) : json(nullptr)},
        {"fileIdentity", id ? json(*id) : json(nullptr)},
        {"revision", rev ? json(*rev) : json(nullptr)},
    };
  }

  if (op == "rename") {
    std::string from_rel = rel.empty() ? params.value("oldPath", params.value("from", "")) : rel;
    std::string to_rel = action.value("destination", params.value("newPath", params.value("to", "")));
    auto src = fs::resolve_confined_path(root_real, from_rel, false, false, false);
    auto dst = fs::resolve_confined_path(root_real, to_rel, true, false, false);
    if (!src || !dst || *src == root_real || *dst == root_real) {
      return json{{"error", {{"code", "invalid_path"}, {"message", "Invalid rename path"}}}};
    }
    if (action.contains("expected") && action["expected"].is_string()) {
      auto cur_id = fs::file_identity(*src, false);
      if (!cur_id || *cur_id != action["expected"].get<std::string>()) {
        return json{{"error", {{"code", "replaced"}, {"message", "Target was replaced since last inspection"}}}};
      }
    }
    std::string err;
    if (!rename_no_clobber(*src, *dst, err)) {
      return json{{"error", {{"code", "rename_failed"}, {"message", err}}}};
    }
    auto new_id = fs::file_identity(*dst, false);
    auto new_rev = fs::file_revision(*dst);
    return json{
        {"ok", true},
        {"identity", new_id ? json(*new_id) : json(nullptr)},
        {"revision", new_rev ? json(*new_rev) : json(nullptr)},
    };
  }

  if (op == "move" || op == "trash") {
    auto target = fs::resolve_confined_path(root_real, rel, false, false, false);
    if (!target || *target == root_real) {
      return json{{"error", {{"code", "invalid_path"}, {"message", "Cannot trash worktree root or path outside root"}}}};
    }
    struct stat src_st {};
    if (::lstat(target->c_str(), &src_st) != 0) {
      return json{{"error", {{"code", "not_found"}, {"message", std::strerror(errno)}}}};
    }
    std::string perm_err;
    if (!check_tree_readable(*target, perm_err)) {
      return json{{"error", {{"code", "permission_denied"}, {"message", perm_err}}}};
    }
    if (action.contains("expected") && action["expected"].is_string()) {
      auto cur_rev = fs::file_revision(*target);
      if (!cur_rev || *cur_rev != action["expected"].get<std::string>()) {
        return json{{"error", {{"code", "changed"}, {"message", "Target changed since last inspection"}}}};
      }
    }
    auto fid = fs::file_identity(*target, false);
    if (!fid) return json{{"error", {{"code", "io_error"}, {"message", "Cannot inspect file identity"}}}};

    std::string token = generate_uuid_v4();
    std::string base = fs::base_name(*target);
    std::string trashed_path;
    std::string info_path;

#ifdef __APPLE__
    std::string trash_dir = fs::join_path(fs::home_dir(), ".Trash");
    if (!fs::ensure_dir(trash_dir, 0700)) {
      return json{{"error", {{"code", "trash_unavailable"}, {"message", "Cannot access ~/.Trash"}}}};
    }
    trashed_path = fs::join_path(trash_dir, "sunshine-" + token + "-" + base);
    if (::rename(target->c_str(), trashed_path.c_str()) != 0) {
      return json{{"error", {{"code", "trash_failed"}, {"message", std::strerror(errno)}}}};
    }
#else
    std::string trash_root = xdg_trash_dir();
    std::string files_dir = fs::join_path(trash_root, "files");
    std::string info_dir = fs::join_path(trash_root, "info");
    if (!fs::ensure_dir(files_dir, 0700) || !fs::ensure_dir(info_dir, 0700)) {
      return json{{"error", {{"code", "trash_unavailable"}, {"message", "Cannot create XDG Trash directories"}}}};
    }
    std::string entry_name = base + "." + token;
    trashed_path = fs::join_path(files_dir, entry_name);
    info_path = fs::join_path(info_dir, entry_name + ".trashinfo");
    std::string iso = now_iso8601_utc();
    if (!iso.empty() && iso.back() == 'Z') iso.pop_back();
    std::string trash_info = "[Trash Info]\nPath=" + url_encode_path(*target) + "\nDeletionDate=" + iso + "\n";
    if (!fs::write_secure_file_atomic(info_path, trash_info)) {
      return json{{"error", {{"code", "trash_failed"}, {"message", "Failed to write .trashinfo"}}}};
    }
    if (::rename(target->c_str(), trashed_path.c_str()) != 0) {
      int e = errno;
      ::unlink(info_path.c_str());
      if (e == EXDEV) {
        return json{{"error", {{"code", "cross_device_trash"},
                               {"message", "XDG Trash is on a different filesystem from worktree"}}}};
      }
      return json{{"error", {{"code", "trash_failed"}, {"message", std::strerror(e)}}}};
    }
#endif
    remember_record(TrashRecord{token, root_real, *target, trashed_path, info_path, *fid});
    return json{
        {"ok", true},
        {"id", token},
        {"restoreToken", token},
        {"trashedPath", trashed_path},
        {"identity", *fid},
        {"fileIdentity", *fid},
    };
  }

  if (op == "restore") {
    std::string token = action.value("id", params.value("restoreToken", params.value("token", "")));
    TrashRecord rec;
    if (!lookup_record(token, rec)) {
      return json{{"error", {{"code", "restore_not_found"}, {"message", "Unknown or evicted restore token"}}}};
    }
    if (rec.root_path != root_real) {
      return json{{"error", {{"code", "invalid_root"}, {"message", "Restore root mismatch"}}}};
    }
    if (!rel.empty()) {
      auto expected_dst = fs::resolve_confined_path(root_real, rel, true, false, false);
      if (!expected_dst || *expected_dst != rec.original_path) {
        return json{{"error", {{"code", "restore_target_mismatch"}, {"message", "Restore path does not match trashed item"}}}};
      }
    }
    auto cur_id = fs::file_identity(rec.trashed_path, false);
    if (!cur_id || *cur_id != rec.file_identity) {
      return json{{"error", {{"code", "identity_mismatch"}, {"message", "Trashed item identity changed"}}}};
    }
    struct stat dst_st {};
    if (::lstat(rec.original_path.c_str(), &dst_st) == 0) {
      return json{{"error", {{"code", "already_exists"}, {"message", "Original path already exists"}}}};
    }
    if (!fs::ensure_dir(fs::parent_dir(rec.original_path))) {
      return json{{"error", {{"code", "io_error"}, {"message", "Failed to recreate parent directory"}}}};
    }
    if (::rename(rec.trashed_path.c_str(), rec.original_path.c_str()) != 0) {
      return json{{"error", {{"code", "restore_failed"}, {"message", std::strerror(errno)}}}};
    }
    if (!rec.trash_info_path.empty()) ::unlink(rec.trash_info_path.c_str());
    auto new_rev = fs::file_revision(rec.original_path);
    auto new_id = fs::file_identity(rec.original_path, false);
    return json{
        {"ok", true},
        {"restoredPath", rec.original_path},
        {"revision", new_rev ? json(*new_rev) : json(nullptr)},
        {"identity", new_id ? json(*new_id) : json(nullptr)},
    };
  }

  return json{{"error", {{"code", "unsupported_operation"}, {"message", "Unknown fileOperation: " + op}}}};
}

json TrashService::open_in_file_manager(const json& params) {
  std::string owner = params.value("ownerHostId", "local");
  if (owner != "local") {
    return json{{"error", {{"code", "phase1_surface_disabled"}, {"message", "Only local host is supported"}}}};
  }
  std::string path = params.value("path", "");
  if (path.empty() || !fs::path_exists(path)) {
    return json{{"error", {{"code", "not_found"}, {"message", "Path does not exist"}}}};
  }
  if (std::getenv("ORCA_BACKGROUND_LAUNCH") && std::string(std::getenv("ORCA_BACKGROUND_LAUNCH")) == "1") {
    return json{{"ok", true}, {"suppressedBackground", true}};
  }
#ifdef __APPLE__
  auto res = proc::run_sync("/usr/bin/open", {"-R", path});
#else
  std::string dir = fs::is_directory(path) ? path : fs::parent_dir(path);
  auto res = proc::run_sync("xdg-open", {dir});
#endif
  return json{{"ok", res.exit_code == 0}};
}

json TrashService::open_in_external_editor(const json& params) {
  std::string owner = params.value("ownerHostId", "local");
  if (owner != "local") {
    return json{{"error", {{"code", "phase1_surface_disabled"}, {"message", "Only local host is supported"}}}};
  }
  std::string path = params.value("path", "");
  std::string editor = params.value("editor", "");
  if (path.empty() || !fs::path_exists(path)) {
    return json{{"error", {{"code", "not_found"}, {"message", "Path does not exist"}}}};
  }
  if (std::getenv("ORCA_BACKGROUND_LAUNCH") && std::string(std::getenv("ORCA_BACKGROUND_LAUNCH")) == "1") {
    return json{{"ok", true}, {"suppressedBackground", true}};
  }
  if (!editor.empty()) {
    std::string bin = proc::find_executable_in_path(editor, {"/opt/homebrew/bin", "/usr/local/bin"});
    if (!bin.empty()) {
      auto res = proc::run_sync(bin, {path});
      return json{{"ok", res.exit_code == 0}};
    }
  }
  for (const char* candidate : {"code", "cursor", "zed", "subl"}) {
    std::string bin = proc::find_executable_in_path(candidate, {"/opt/homebrew/bin", "/usr/local/bin"});
    if (!bin.empty()) {
      auto res = proc::run_sync(bin, {path});
      return json{{"ok", res.exit_code == 0}, {"editor", candidate}};
    }
  }
  return json{{"error", {{"code", "editor_not_found"}, {"message", "No external editor found in PATH"}}}};
}

}  // namespace sunshine::services
