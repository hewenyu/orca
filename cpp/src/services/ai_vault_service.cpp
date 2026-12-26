#include "services/ai_vault_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

namespace sunshine::services {
namespace {

class IndexWrite {
 public:
  explicit IndexWrite(storage::SqliteDb& db)
      : db_(db), lock_(db.mutex()), active_(db.exec("BEGIN IMMEDIATE")) {}
  ~IndexWrite() {
    if (active_) db_.exec("ROLLBACK");
  }
  explicit operator bool() const { return active_; }
  bool commit() {
    if (!active_ || !db_.exec("COMMIT")) return false;
    active_ = false;
    return true;
  }

 private:
  storage::SqliteDb& db_;
  std::lock_guard<std::mutex> lock_;
  bool active_;
};

}  // namespace

AiVaultService::AiVaultService(std::string profile_dir)
    : profile_dir_(std::move(profile_dir)),
      db_path_(fs::join_path(profile_dir_, "ai-vault.db")) {}

bool AiVaultService::open() {
  if (!fs::ensure_dir(profile_dir_, 0700)) return false;
  if (!db_.open(db_path_, false)) return false;
  return ensure_schema();
}

bool AiVaultService::ensure_schema() {
  IndexWrite change(db_);
  if (!change || !db_.exec("CREATE TABLE IF NOT EXISTS vault_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)")) return false;
  bool rebuild;
  {
    storage::Stmt version(db_.raw(), "SELECT value FROM vault_meta WHERE key='opt_in_index'");
    if (!version) return false;
    const int status = version.step();
    if (status != SQLITE_DONE && status != SQLITE_ROW) return false;
    if (status == SQLITE_ROW && version.col_text(0) != "1" && version.col_text(0) != "2") return false;
    rebuild = status == SQLITE_DONE || version.col_text(0) == "1";
  }
  if (rebuild && !db_.exec(
          "DROP TABLE IF EXISTS vault_fts; DROP TABLE IF EXISTS vault_sessions; "
          "INSERT OR REPLACE INTO vault_meta(key,value) VALUES('opt_in_index','2');")) return false;
  if (!db_.exec(R"SQL(
    CREATE TABLE IF NOT EXISTS vault_sessions (
      row_id INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      session_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      title TEXT NOT NULL,
      cwd TEXT,
      branch TEXT,
      codex_home TEXT,
      file_path TEXT NOT NULL,
      mtime_ms INTEGER NOT NULL,
      message_count INTEGER NOT NULL DEFAULT 0,
      prefix_hash TEXT NOT NULL,
      snippet TEXT NOT NULL,
      preview_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS vault_fts USING fts5(
      id UNINDEXED,
      provider,
      title,
      cwd,
      snippet
    );
  )SQL")) return false;
  if (!change.commit()) return false;
  storage::Stmt st(db_.raw(), "SELECT value FROM vault_meta WHERE key='search_enabled';");
  if (st && st.step() == SQLITE_ROW) {
    search_enabled_.store(st.col_text(0) == "1");
  }
  return true;
}

void AiVaultService::notify_progress(const json& state) {
  std::map<uint64_t, std::function<void(const json&)>> copy;
  {
    std::lock_guard<std::mutex> lk(sub_mu_);
    last_progress_ = state;
    copy = progress_subs_;
  }
  for (const auto& [_, cb] : copy) {
    if (cb) cb(state);
  }
}

uint64_t AiVaultService::subscribe_scan_progress(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lk(sub_mu_);
  uint64_t id = next_sub_++;
  progress_subs_[id] = std::move(cb);
  return id;
}

void AiVaultService::unsubscribe_scan_progress(uint64_t id) {
  std::lock_guard<std::mutex> lk(sub_mu_);
  progress_subs_.erase(id);
}

json AiVaultService::get_scan_progress() {
  std::lock_guard<std::mutex> lk(sub_mu_);
  return last_progress_;
}

json AiVaultService::search_status() {
  int64_t count = 0;
  if (db_) {
    std::lock_guard<std::mutex> lk(db_.mutex());
    storage::Stmt st(db_.raw(), "SELECT COUNT(*) FROM vault_fts;");
    if (st && st.step() == SQLITE_ROW) count = st.col_int64(0);
  }
  return json{
      {"enabled", search_enabled_.load()},
      {"indexedSessions", count},
      {"dbPath", db_path_},
  };
}

json AiVaultService::set_search_enabled(const json& params) {
  bool enabled = params.value("enabled", false);
  if (db_) {
    std::lock_guard scan(scan_mu_);
    std::lock_guard<std::mutex> lk(db_.mutex());
    storage::Stmt st(db_.raw(),
                     "INSERT INTO vault_meta(key,value) VALUES('search_enabled',?1) "
                     "ON CONFLICT(key) DO UPDATE SET value=excluded.value;");
    st.bind_text(1, enabled ? "1" : "0");
    if (st.step() == SQLITE_DONE) search_enabled_.store(enabled);
  }
  if (enabled) reindex(json::object());
  return search_status();
}

json AiVaultService::clear_search_index() {
  std::lock_guard scan(scan_mu_);
  if (db_) {
    std::lock_guard<std::mutex> lk(db_.mutex());
    if (!db_.exec("BEGIN IMMEDIATE; DELETE FROM vault_fts; DELETE FROM vault_sessions; COMMIT;")) {
      db_.exec("ROLLBACK");
      return json{{"ok", false}};
    }
  }
  scanned_.store(false);
  json st = search_status();
  st["ok"] = true;
  return st;
}

bool AiVaultService::current_entry(const std::string& id, int64_t mtime_ms, const std::string& prefix_hash) {
  const auto key = (search_enabled_.load() ? "search:" : "browse:") + prefix_hash;
  std::lock_guard lock(db_.mutex());
  storage::Stmt check(db_.raw(), "SELECT prefix_hash,mtime_ms FROM vault_sessions WHERE id=?1");
  if (!check) return false;
  check.bind_text(1, id);
  return check.step() == SQLITE_ROW && check.col_text(0) == key && check.col_int64(1) == mtime_ms;
}

void AiVaultService::upsert_session(const std::string& id,
                                    const std::string& session_id,
                                    const std::string& provider,
                                    const std::string& title,
                                    const std::string& cwd,
                                    const std::string& branch,
                                    const std::string& codex_home,
                                    const std::string& file_path,
                                    int64_t mtime_ms,
                                    int64_t message_count,
                                    const std::string& prefix_hash,
                                    const std::string& snippet,
                                    const std::string& preview_json) {
  if (!id.starts_with("sunshine:") && owned_source(provider, session_id, file_path)) return;
  const bool index = search_enabled_.load();
  const auto key = (index ? "search:" : "browse:") + prefix_hash;
  IndexWrite change(db_);
  if (!change) return;
  int64_t row;
  {
    storage::Stmt up(db_.raw(),
                     "INSERT INTO vault_sessions(id,session_id,provider,title,cwd,branch,codex_home,"
                     "file_path,mtime_ms,message_count,prefix_hash,snippet,preview_json) "
                     "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) "
                     "ON CONFLICT(id) DO UPDATE SET session_id=excluded.session_id,provider=excluded.provider,"
                     "title=excluded.title,cwd=excluded.cwd,branch=excluded.branch,codex_home=excluded.codex_home,"
                     "file_path=excluded.file_path,mtime_ms=excluded.mtime_ms,message_count=excluded.message_count,"
                     "prefix_hash=excluded.prefix_hash,snippet=excluded.snippet,preview_json=excluded.preview_json "
                     "RETURNING row_id");
    if (!up) return;
    up.bind_text(1, id);
    up.bind_text(2, session_id);
    up.bind_text(3, provider);
    up.bind_text(4, title);
    if (cwd.empty()) up.bind_null(5); else up.bind_text(5, cwd);
    if (branch.empty()) up.bind_null(6); else up.bind_text(6, branch);
    if (codex_home.empty()) up.bind_null(7); else up.bind_text(7, codex_home);
    up.bind_text(8, file_path);
    up.bind_int64(9, mtime_ms);
    up.bind_int64(10, message_count);
    up.bind_text(11, key);
    up.bind_text(12, "");
    up.bind_text(13, preview_json);
    if (up.step() != SQLITE_ROW) return;
    row = up.col_int64(0);
    if (up.step() != SQLITE_DONE) return;
  }
  if (index) {
    storage::Stmt ins(db_.raw(), "INSERT OR REPLACE INTO vault_fts(rowid,id,provider,title,cwd,snippet) "
                                "VALUES(?1,?2,?3,?4,?5,?6)");
    if (!ins) return;
    ins.bind_int64(1, row);
    ins.bind_text(2, id);
    ins.bind_text(3, provider);
    ins.bind_text(4, title);
    ins.bind_text(5, cwd);
    ins.bind_text(6, snippet);
    if (ins.step() != SQLITE_DONE) return;
  }
  change.commit();
}

void AiVaultService::remove_index_entry(const std::string& id) {
  IndexWrite change(db_);
  if (!change) return;
  for (const auto* sql : {"DELETE FROM vault_fts WHERE rowid=(SELECT row_id FROM vault_sessions WHERE id=?1)",
                          "DELETE FROM vault_sessions WHERE id=?1"}) {
    storage::Stmt del(db_.raw(), sql);
    if (!del) return;
    del.bind_text(1, id);
    if (del.step() != SQLITE_DONE) return;
  }
  change.commit();
}

json AiVaultService::reindex(const json& params) {
  std::lock_guard scan(scan_mu_);
  if (!db_) return json{{"ok", false}};
  std::string scan_id = generate_uuid_v4();
  std::string scan_key = "local";
  notify_progress(json{{"type", "progress"}, {"scanKey", scan_key}, {"progress", json{{"scanId", scan_id}, {"stage", "scanning"}, {"scanned", 0}, {"total", 4}}}});
  scan_sunshine_journals();
  scan_node_journal();
  scan_claude_projects();
  scan_codex_sessions();
  include_ide_.store(params.value("includeAntigravityIdeSessions", false));
  scan_antigravity_sessions();
  prune_files();
  scanned_.store(true);
  notify_progress(json{{"type", "progress"}, {"scanKey", scan_key}, {"progress", json{{"scanId", scan_id}, {"stage", "finished"}, {"scanned", 4}, {"total", 4}}}});
  return index_status();
}

json AiVaultService::index_status() {
  return search_status();
}

}  // namespace sunshine::services
