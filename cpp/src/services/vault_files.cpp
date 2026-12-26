#include "services/ai_vault_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "crypto/crypto.hpp"
#include "services/vault_transcript.hpp"

#include <sys/stat.h>

#include <algorithm>
#include <cerrno>
#include <cctype>
#include <charconv>
#include <cstdlib>
#include <filesystem>

namespace sunshine::services {
namespace vault {

std::optional<FileStamp> stamp(const std::string& path) {
  struct stat st {};
  if (::lstat(path.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return std::nullopt;
#ifdef __APPLE__
  auto time = st.st_mtimespec;
  auto change = st.st_ctimespec;
#else
  auto time = st.st_mtim;
  auto change = st.st_ctim;
#endif
  auto signature = std::to_string(st.st_dev) + "/" + std::to_string(st.st_ino) + "/" + std::to_string(st.st_size) +
                   "/" + std::to_string(time.tv_nsec) + "/" + std::to_string(change.tv_sec) + "/" + std::to_string(change.tv_nsec);
  return FileStamp{static_cast<int64_t>(time.tv_sec) * 1000 + time.tv_nsec / 1000000, signature};
}

}  // namespace vault
namespace {

namespace files = std::filesystem;

std::string codex_home() {
  return fs::join_path(fs::home_dir(), ".codex");
}

std::string alternate_home() {
  const char* home = std::getenv("CODEX_HOME");
  if (!home || *home != '/') return {};
  auto path = files::path(home).lexically_normal().string();
  while (path.size() > 1 && path.back() == '/') path.pop_back();
  return path == codex_home() || path == "/" ? "" : path;
}

std::vector<std::string> claude_roots() {
  std::vector<std::string> result{fs::join_path(fs::home_dir(), ".claude/projects")};
  if (auto* configured = std::getenv("CLAUDE_CONFIG_DIR"); configured && *configured == '/') {
    auto custom = (files::path(configured) / "projects").lexically_normal().string();
    if (custom != result.front()) result.insert(result.begin(), custom);
  }
  return result;
}

std::vector<std::string> agy_roots(bool include_ide) {
  auto gemini = fs::join_path(fs::home_dir(), ".gemini");
  std::vector<std::string> roots{gemini + "/antigravity-cli/brain"};
  if (include_ide) {
    for (const char* origin : {"antigravity-ide", "antigravity", "antigravity-acp"}) {
      roots.push_back(fs::join_path(gemini, origin) + "/brain");
    }
  }
  return roots;
}

std::string containing_root(const std::vector<std::string>& roots, const std::string& path) {
  for (const auto& root : roots) {
    if (path.starts_with(root + "/")) return root;
  }
  return {};
}

std::string workspace_uri(const std::string& raw) {
  auto uris = json::parse(raw, nullptr, false);
  if (!uris.is_array()) return {};
  for (const auto& item : uris) {
    if (!item.is_string()) continue;
    const auto& uri = item.get_ref<const std::string&>();
    if (!uri.starts_with("file:///")) continue;
    std::string path;
    for (size_t i = 7; i < uri.size(); ++i) {
      if (uri[i] != '%') {
        path += uri[i];
        continue;
      }
      if (i + 2 >= uri.size()) return {};
      unsigned value = 0;
      auto pos = uri.data() + i + 1;
      auto parsed = std::from_chars(pos, pos + 2, value, 16);
      if (parsed.ec != std::errc{} || parsed.ptr != pos + 2 || !value) return {};
      path += static_cast<char>(value);
      i += 2;
    }
    if (is_valid_utf8(path) && path.find('\0') == std::string::npos) return path;
  }
  return {};
}

struct Summary {
  std::string title;
  std::string cwd;
  std::string parent;
};

std::map<std::string, Summary> summaries(const std::string& root) {
  std::map<std::string, Summary> result;
  storage::SqliteDb db;
  if (!db.open(fs::join_path(root, "conversation_summaries.db"), true)) return result;
  storage::Stmt columns(db.raw(), "PRAGMA table_info(conversation_summaries)");
  if (!columns) return result;
  std::set<std::string> names;
  while (columns.step() == SQLITE_ROW) names.insert(columns.col_text(1));
  if (!names.contains("conversation_id")) return result;
  std::string sql = "SELECT conversation_id";
  for (const std::string name : {"title", "workspace_uris", "parent_conversation_id", "workspace_path"}) {
    sql += names.contains(name) ? ",substr(" + name + ",1,16384)" : ",NULL";
  }
  sql += " FROM conversation_summaries";
  storage::Stmt stmt(db.raw(), sql.c_str());
  if (!stmt) return result;
  while (stmt.step() == SQLITE_ROW) {
    auto cwd = workspace_uri(stmt.col_text(2));
    if (cwd.empty()) cwd = stmt.col_text(4);
    result[stmt.col_text(0)] = {stmt.col_text(1), cwd, stmt.col_text(3)};
  }
  return result;
}

template<class Visit>
void visit_directory(const files::path& path, const Visit& visit) {
  std::error_code ec;
  files::directory_iterator end;
  for (files::directory_iterator it(path, files::directory_options::skip_permission_denied, ec);
       !ec && it != end; it.increment(ec)) {
    std::error_code error;
    auto status = it->symlink_status(error);
    if (error || files::is_symlink(status) || !is_valid_utf8(it->path().string())) continue;
    visit(it->path(), status);
  }
}

void collect_rollouts(const files::path& path, std::vector<std::string>& rollouts, int depth = 0) {
  if (depth > 6) return;
  visit_directory(path, [&](const files::path& child, auto status) {
    if (files::is_directory(status)) {
      collect_rollouts(child, rollouts, depth + 1);
    } else if (files::is_regular_file(status)) {
      auto name = child.filename().string();
      if (name.starts_with("rollout-") && (name.ends_with(".jsonl") || name.ends_with(".jsonl.zst"))) {
        rollouts.push_back(child.string());
      }
    }
  });
}

}  // namespace

std::optional<vault::Source> AiVaultService::current_file(const json& entry) {
  if (entry.contains("error") || entry.value("native", false) || entry.value("legacyJournal", false)) return std::nullopt;
  const auto agent = vault::field(entry, "agent");
  const auto path = vault::field(entry, "filePath");
  const auto sid = vault::field(entry, "sessionId");
  const auto home = vault::field(entry, "codexHome");
  if (sid.empty() || path.empty() || owned_source(agent, sid, path)) return std::nullopt;
  std::string root;
  if (agent == "claude") root = containing_root(claude_roots(), path);
  else if (agent == "antigravity") root = containing_root(agy_roots(true), path);
  else if (agent == "codex" && (home.empty() || home == alternate_home())) {
    const auto target = home.empty() ? codex_home() : home;
    root = fs::join_path(target, path.starts_with(target + "/archived_sessions/") ? "archived_sessions" : "sessions");
  }
  if (root.empty() || !path.starts_with(root + "/")) return std::nullopt;
  const auto canonical = fs::realpath_safe(root);
  if (canonical.empty() || fs::realpath_safe(path) != canonical + path.substr(root.size())) return std::nullopt;
  if (agent == "antigravity" && !path.starts_with(root + "/" + sid + "/.system_generated/logs/")) return std::nullopt;
  auto source = vault::source(agent, path);
  if (!source || source->stamp.modified != entry.at("modified").get<int64_t>() ||
      !vault::field(entry, "signature").ends_with(":" + source->stamp.signature)) return std::nullopt;
  for (const auto& variant : source->variants) {
    if (variant.front() == path) return source;
  }
  return std::nullopt;
}

void AiVaultService::scan_file(const std::string& agent, const std::string& hint, const std::string& source_id,
                               const std::string& home, const std::string& cwd, const std::string& title) {
  if (owned_source(agent, source_id, hint) || !is_valid_utf8(cwd) || !is_valid_utf8(title)) return;
  auto source = vault::source(agent, hint);
  if (!source || owned_source(agent, source_id, source->path())) return;
  const auto& path = source->path();
  const auto id = vault::source_id(agent, path);
  auto key = crypto::sha256_hex(json::array({cwd, title, home, path}).dump()).substr(0, 16) + ":" + source->stamp.signature;
  if (agent == "claude") key = "project-location:" + key;
  if (current_entry(id, source->stamp.modified, key)) return;
  auto parsed = vault::provider(*source, agent, false);
  if (!parsed) {
    remove_index_entry(id);
    return;
  }
  if (owned_source(agent, source_id, parsed->source_path)) return;
  auto sid = parsed->provider_id.empty() ? source_id : parsed->provider_id;
  if (sid.empty() || sid.size() > 256 || sid.starts_with('-') ||
      std::any_of(sid.begin(), sid.end(), [](unsigned char c) {
        return !std::isalnum(c) && c != '-' && c != '_' && c != '.';
      })) return;
  auto name = !title.empty() ? title : parsed->title;
  if (name.empty()) name = parsed->first_user;
  if (name.empty()) name = sid;
  auto metadata = parsed->metadata();
  if (source->managed) metadata["managedTranscript"] = true;
  upsert_session(id, sid, agent, vault::prefix(vault::single_line(name), 140),
                 parsed->cwd.empty() ? cwd : parsed->cwd, parsed->branch, home, parsed->source_path, source->stamp.modified,
                 parsed->count, key, parsed->search_text, metadata.dump());
}

void AiVaultService::scan_claude_projects() {
  for (const auto& root : claude_roots()) {
    visit_directory(root, [&](const auto& project, auto status) {
      if (!files::is_directory(status)) return;
      visit_directory(project, [&](const files::path& file, auto type) {
        if (files::is_regular_file(type) && file.extension() == ".jsonl") {
          scan_file("claude", file.string(), file.stem().string());
        }
      });
    });
  }
}

void AiVaultService::scan_codex_sessions() {
  std::vector<std::string> homes{codex_home()};
  if (auto path = alternate_home(); !path.empty()) homes.push_back(path);
  for (const auto& home : homes) {
    std::vector<std::string> files;
    collect_rollouts(fs::join_path(home, "sessions"), files);
    collect_rollouts(fs::join_path(home, "archived_sessions"), files);
    for (const auto& file : files) {
      if (file.ends_with(".zst") && fs::is_regular_file(file.substr(0, file.size() - 4))) continue;
      scan_file("codex", file, vault::rollout_id(file), home == codex_home() ? "" : home);
    }
  }
}

void AiVaultService::scan_antigravity_sessions() {
  for (const auto& brain : agy_roots(include_ide_.load())) {
    auto meta = summaries(fs::parent_dir(brain));
    visit_directory(brain, [&](const files::path& dir, auto status) {
      if (!files::is_directory(status)) return;
      auto sid = dir.filename().string();
      auto info = meta[sid];
      for (int i = 0; i < 12 && info.cwd.empty() && !info.parent.empty(); ++i) {
        auto parent = meta.find(info.parent);
        if (parent == meta.end()) break;
        info.cwd = parent->second.cwd;
        info.parent = parent->second.parent;
      }
      auto file = dir / ".system_generated/logs/transcript.jsonl";
      scan_file("antigravity", file.string(), sid, "", info.cwd, info.title);
    });
  }
}

void AiVaultService::prune_files() {
  std::vector<std::string> remove;
  {
    std::lock_guard lock(db_.mutex());
    auto claude = claude_roots();
    auto agy = agy_roots(true);
    storage::Stmt st(db_.raw(), "SELECT id,file_path,codex_home,provider FROM vault_sessions "
                                "WHERE id NOT LIKE 'sunshine:%' AND id NOT LIKE 'node:%'");
    if (!st) return;
    while (st.step() == SQLITE_ROW) {
      auto path = st.col_text(1);
      auto home = st.col_text(2);
      struct stat status {};
      if ((st.col_text(3) == "antigravity" && containing_root(agy, path).empty()) ||
          (st.col_text(3) == "claude" && containing_root(claude, path).empty()) ||
          st.col_text(0) != vault::source_id(st.col_text(3), path) ||
          (!home.empty() && home != alternate_home()) ||
          (!path.ends_with(".jsonl") && !path.ends_with(".jsonl.zst")) ||
          (path.ends_with(".zst") && fs::is_regular_file(path.substr(0, path.size() - 4))) ||
          (::lstat(path.c_str(), &status) == 0 ? !S_ISREG(status.st_mode) : errno == ENOENT || errno == ENOTDIR)) {
        remove.push_back(st.col_text(0));
      }
    }
  }
  for (const auto& id : remove) remove_index_entry(id);
}

}  // namespace sunshine::services
