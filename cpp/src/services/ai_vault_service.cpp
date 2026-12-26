#include "services/ai_vault_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/utf_hash.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>
#include <zstd.h>

#include <algorithm>
#include <chrono>
#include <ctime>
#include <iomanip>
#include <sstream>
#include <vector>

namespace sunshine::services {
namespace {

int64_t mtime_ms_of(const struct stat& st) {
#ifdef __APPLE__
  return static_cast<int64_t>(st.st_mtimespec.tv_sec) * 1000LL +
         static_cast<int64_t>(st.st_mtimespec.tv_nsec) / 1000000LL;
#else
  return static_cast<int64_t>(st.st_mtim.tv_sec) * 1000LL +
         static_cast<int64_t>(st.st_mtim.tv_nsec) / 1000000LL;
#endif
}

std::string iso_from_ms(int64_t ms) {
  std::time_t secs = static_cast<std::time_t>(ms / 1000);
  struct tm utc {};
  ::gmtime_r(&secs, &utc);
  std::ostringstream oss;
  oss << std::put_time(&utc, "%Y-%m-%dT%H:%M:%S") << "."
      << std::setw(3) << std::setfill('0') << std::abs(ms % 1000) << "Z";
  return oss.str();
}

std::string read_prefix_hash(const std::string& path) {
  auto bytes = fs::read_file(path, 8192);
  if (!bytes) return "";
  return crypto::sha256_hex(*bytes);
}

void collect_codex_files(const std::string& dir_path,
                         std::vector<std::string>& plain_jsonl,
                         std::vector<std::string>& zst_jsonl,
                         int depth = 0) {
  if (depth > 6) return;
  DIR* dir = ::opendir(dir_path.c_str());
  if (!dir) return;
  while (struct dirent* ent = ::readdir(dir)) {
    std::string name(ent->d_name);
    if (name == "." || name == "..") continue;
    std::string full = fs::join_path(dir_path, name);
    struct stat st {};
    if (::stat(full.c_str(), &st) != 0) continue;
    if (S_ISDIR(st.st_mode)) {
      collect_codex_files(full, plain_jsonl, zst_jsonl, depth + 1);
    } else if (S_ISREG(st.st_mode)) {
      if (name.ends_with(".jsonl")) plain_jsonl.push_back(full);
      else if (name.ends_with(".jsonl.zst")) zst_jsonl.push_back(full);
    }
  }
  ::closedir(dir);
}

struct ParsedTranscript {
  std::string cwd;
  std::string branch;
  std::string first_user;
  int64_t message_count = 0;
  json preview_messages = json::array();
  std::string full_text;
};

ParsedTranscript parse_jsonl_preview(const std::string& content) {
  ParsedTranscript out;
  std::istringstream iss(content);
  std::string line;
  while (std::getline(iss, line)) {
    if (line.empty()) continue;
    json obj = json::parse(line, nullptr, false);
    if (obj.is_discarded()) continue;
    if (out.cwd.empty() && obj.contains("cwd") && obj["cwd"].is_string()) {
      out.cwd = obj["cwd"].get<std::string>();
    }
    if (out.branch.empty() && obj.contains("gitBranch") && obj["gitBranch"].is_string()) {
      out.branch = obj["gitBranch"].get<std::string>();
    }
    std::string role;
    std::string text;
    if (obj.contains("type") && obj["type"].is_string()) {
      std::string t = obj["type"].get<std::string>();
      if ((t == "user" || t == "assistant") && obj.contains("message") && obj["message"].is_object()) {
        role = t;
        const auto& c = obj["message"].value("content", json());
        if (c.is_string()) text = c.get<std::string>();
        else if (c.is_array()) {
          for (const auto& b : c) {
            if (b.is_object() && b.value("type", "") == "text" && b.contains("text")) {
              if (!text.empty()) text.push_back('\n');
              text += b["text"].get<std::string>();
            }
          }
        }
      }
    }
    if (role.empty() && obj.contains("payload") && obj["payload"].is_object()) {
      const auto& pl = obj["payload"];
      if (out.cwd.empty() && pl.contains("cwd") && pl["cwd"].is_string()) {
        out.cwd = pl["cwd"].get<std::string>();
      }
      if (pl.contains("role") && pl["role"].is_string()) {
        role = pl["role"].get<std::string>();
        if (pl.contains("content") && pl["content"].is_string()) {
          text = pl["content"].get<std::string>();
        }
      }
    }
    if ((role == "user" || role == "assistant") && !text.empty()) {
      out.message_count++;
      if (role == "user" && out.first_user.empty()) out.first_user = text;
      if (out.preview_messages.size() < 6) {
        out.preview_messages.push_back(json{{"role", role}, {"text", text.substr(0, 600)}});
      }
      if (out.full_text.size() < 32768) {
        out.full_text += text;
        out.full_text.push_back('\n');
      }
    }
  }
  return out;
}

std::string normalize_agent_name(const std::string& p) {
  if (p == "agy") return "antigravity";
  return p;
}

bool path_matches_scopes(const std::string& cwd, const std::string& file_path, const json& scopes) {
  if (!scopes.is_array() || scopes.empty()) return true;
  for (const auto& s : scopes) {
    if (!s.is_string()) continue;
    std::string sp = s.get<std::string>();
    if (sp.empty()) continue;
    if (!cwd.empty() && (cwd == sp || cwd.starts_with(sp + "/"))) return true;
    if (!file_path.empty() && file_path.starts_with(sp + "/")) return true;
  }
  return false;
}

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
  std::lock_guard<std::mutex> lk(db_.mutex());
  if (!db_.exec(R"SQL(
    CREATE TABLE IF NOT EXISTS vault_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS vault_sessions (
      id TEXT PRIMARY KEY,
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
  storage::Stmt version(db_.raw(), "SELECT value FROM vault_meta WHERE key='opt_in_index';");
  if (!version) return false;
  if (version.step() == SQLITE_DONE && !db_.exec(
          "BEGIN IMMEDIATE; DELETE FROM vault_fts; DELETE FROM vault_sessions; "
          "INSERT OR IGNORE INTO vault_meta(key,value) VALUES('opt_in_index','1'); COMMIT;")) {
    db_.exec("ROLLBACK");
    return false;
  }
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
  json st = search_status();
  st["ok"] = true;
  return st;
}

std::string AiVaultService::decompress_zst(const std::string& path, size_t max_bytes) {
  auto compressed = fs::read_file(path, 64 * 1024 * 1024);
  if (!compressed || compressed->empty()) return "";
  ZSTD_DStream* ds = ZSTD_createDStream();
  if (!ds) return "";
  ZSTD_initDStream(ds);
  std::string out;
  ZSTD_inBuffer in{compressed->data(), compressed->size(), 0};
  std::vector<char> chunk(ZSTD_DStreamOutSize());
  while (in.pos < in.size && out.size() < max_bytes) {
    ZSTD_outBuffer ob{chunk.data(), chunk.size(), 0};
    size_t ret = ZSTD_decompressStream(ds, &ob, &in);
    if (ZSTD_isError(ret)) break;
    size_t room = max_bytes - out.size();
    out.append(chunk.data(), std::min(ob.pos, room));
    if (ret == 0 && in.pos < in.size) {
      ZSTD_DCtx_reset(ds, ZSTD_reset_session_only);
    }
  }
  ZSTD_freeDStream(ds);
  return out;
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
  const bool index = search_enabled_.load();
  const auto key = (index ? "search:" : "browse:") + prefix_hash;
  std::lock_guard<std::mutex> lk(db_.mutex());
  {
    storage::Stmt check(db_.raw(), "SELECT prefix_hash, mtime_ms FROM vault_sessions WHERE id = ?1;");
    check.bind_text(1, id);
    if (check.step() == SQLITE_ROW) {
      if (check.col_text(0) == key && check.col_int64(1) == mtime_ms) return;
    }
  }
  {
    storage::Stmt up(db_.raw(),
                     "INSERT INTO vault_sessions(id,session_id,provider,title,cwd,branch,codex_home,"
                     "file_path,mtime_ms,message_count,prefix_hash,snippet,preview_json) "
                     "VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) "
                     "ON CONFLICT(id) DO UPDATE SET session_id=excluded.session_id,provider=excluded.provider,"
                     "title=excluded.title,cwd=excluded.cwd,branch=excluded.branch,codex_home=excluded.codex_home,"
                     "file_path=excluded.file_path,mtime_ms=excluded.mtime_ms,message_count=excluded.message_count,"
                     "prefix_hash=excluded.prefix_hash,snippet=excluded.snippet,preview_json=excluded.preview_json;");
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
    up.bind_text(12, index ? snippet : "");
    up.bind_text(13, preview_json);
    if (up.step() != SQLITE_DONE) return;
  }
  if (!index) return;
  {
    storage::Stmt del(db_.raw(), "DELETE FROM vault_fts WHERE id = ?1;");
    del.bind_text(1, id);
    del.step();
  }
  {
    storage::Stmt ins(db_.raw(), "INSERT INTO vault_fts(id,provider,title,cwd,snippet) VALUES(?1,?2,?3,?4,?5);");
    ins.bind_text(1, id);
    ins.bind_text(2, provider);
    ins.bind_text(3, title);
    ins.bind_text(4, cwd);
    ins.bind_text(5, snippet);
    ins.step();
  }
}

void AiVaultService::scan_claude_projects() {
  std::string root = fs::join_path(fs::home_dir(), ".claude/projects");
  DIR* dir = ::opendir(root.c_str());
  if (!dir) return;
  while (struct dirent* ent = ::readdir(dir)) {
    std::string bucket(ent->d_name);
    if (bucket == "." || bucket == "..") continue;
    std::string bdir = fs::join_path(root, bucket);
    DIR* bd = ::opendir(bdir.c_str());
    if (!bd) continue;
    while (struct dirent* fe = ::readdir(bd)) {
      std::string fname(fe->d_name);
      if (!fname.ends_with(".jsonl")) continue;  // depth-0 only
      std::string full = fs::join_path(bdir, fname);
      struct stat st {};
      if (::stat(full.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) continue;
      std::string sid = fname.substr(0, fname.size() - 6);
      auto head = fs::read_file(full, 256 * 1024).value_or("");
      auto parsed = parse_jsonl_preview(head);
      std::string title = parsed.first_user.empty() ? sid : parsed.first_user;
      if (title.size() > 140) title.resize(140);
      upsert_session("claude:" + sid, sid, "claude", title, parsed.cwd, parsed.branch, "", full,
                     mtime_ms_of(st), parsed.message_count, read_prefix_hash(full),
                     parsed.full_text,
                     parsed.preview_messages.dump());
    }
    ::closedir(bd);
  }
  ::closedir(dir);
}

void AiVaultService::scan_codex_sessions() {
  std::vector<std::string> homes;
  if (const char* ch = std::getenv("CODEX_HOME"); ch && ch[0] != '\0') homes.push_back(ch);
  homes.push_back(fs::join_path(fs::home_dir(), ".codex"));

  std::vector<std::string> plain_jsonl;
  std::vector<std::string> zst_jsonl;
  for (const auto& h : homes) {
    collect_codex_files(fs::join_path(h, "sessions"), plain_jsonl, zst_jsonl);
    collect_codex_files(fs::join_path(h, "archived_sessions"), plain_jsonl, zst_jsonl);
  }
  auto index_one = [&](const std::string& full, bool compressed) {
    struct stat st {};
    if (::stat(full.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return;
    std::string data = compressed ? decompress_zst(full, 256 * 1024) : fs::read_file(full, 256 * 1024).value_or("");
    auto parsed = parse_jsonl_preview(data);
    std::string base = fs::base_name(full);
    std::string sid = base;
    if (sid.ends_with(".jsonl.zst")) sid.resize(sid.size() - 10);
    else if (sid.ends_with(".jsonl")) sid.resize(sid.size() - 6);
    std::string title = parsed.first_user.empty() ? sid : parsed.first_user;
    if (title.size() > 140) title.resize(140);
    std::string ch = fs::join_path(fs::home_dir(), ".codex");
    upsert_session("codex:" + crypto::sha256_hex(full).substr(0, 16), sid, "codex", title,
                   parsed.cwd, parsed.branch, ch, full, mtime_ms_of(st), parsed.message_count,
                   read_prefix_hash(full), parsed.full_text,
                   parsed.preview_messages.dump());
  };
  // Search plain .jsonl across ALL homes before .jsonl.zst.
  for (const auto& p : plain_jsonl) index_one(p, false);
  for (const auto& z : zst_jsonl) index_one(z, true);
}

void AiVaultService::scan_antigravity_sessions() {
  std::string agy_root = fs::join_path(fs::home_dir(), ".gemini/antigravity");
  std::string db_file = fs::join_path(agy_root, "conversation_summaries.db");
  if (fs::is_regular_file(db_file)) {
    storage::SqliteDb sum_db;
    if (sum_db.open(db_file, true)) {
      // SQLite 3.38.2 compatibility: length(CAST(x AS BLOB)) instead of octet_length().
      storage::Stmt st(sum_db.raw(),
                       "SELECT conversation_id, title, workspace_path, length(CAST(title AS BLOB)) "
                       "FROM conversation_summaries LIMIT 500;");
      if (st) {
        while (st.step() == SQLITE_ROW) {
          std::string cid = st.col_text(0);
          std::string title = st.col_text(1);
          std::string ws = st.col_text(2);
          int64_t tlen = st.col_int64(3);
          if (cid.empty()) continue;
          upsert_session("antigravity:" + cid, cid, "antigravity",
                         title.empty() ? cid : title, ws, "", "", db_file, 0, 0,
                         std::to_string(tlen), title + " " + ws, "[]");
        }
      }
    }
  }
  std::string brain = fs::join_path(agy_root, "brain");
  DIR* bd = ::opendir(brain.c_str());
  if (!bd) return;
  while (struct dirent* ent = ::readdir(bd)) {
    std::string cid(ent->d_name);
    if (cid == "." || cid == "..") continue;
    std::string transcript = fs::join_path(brain, cid + "/.system_generated/logs/transcript.jsonl");
    struct stat st {};
    if (::stat(transcript.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) continue;
    auto head = fs::read_file(transcript, 65536).value_or("");
    auto parsed = parse_jsonl_preview(head);
    upsert_session("antigravity:" + cid, cid, "antigravity",
                   parsed.first_user.empty() ? cid : parsed.first_user.substr(0, 140),
                   parsed.cwd, parsed.branch, "", transcript, mtime_ms_of(st), parsed.message_count,
                   read_prefix_hash(transcript), parsed.full_text,
                   parsed.preview_messages.dump());
  }
  ::closedir(bd);
}

void AiVaultService::scan_sunshine_journals() {
  std::string jdb_path = fs::join_path(profile_dir_, "agent-journals.db");
  if (!fs::is_regular_file(jdb_path)) return;
  storage::SqliteDb jdb;
  if (!jdb.open(jdb_path, true)) return;
  storage::Stmt st(jdb.raw(),
                   "SELECT session_id, provider, title, cwd, updated_at FROM sessions LIMIT 1000;");
  if (!st) return;
  while (st.step() == SQLITE_ROW) {
    std::string sid = st.col_text(0);
    std::string prov = normalize_agent_name(st.col_text(1));
    std::string title = st.col_text(2);
    std::string cwd = st.col_text(3);
    int64_t updated = st.col_int64(4);
    upsert_session("sunshine:" + sid, sid, prov, title.empty() ? sid : title, cwd, "", "",
                   jdb_path, updated, 0, std::to_string(updated), title + " " + cwd, "[]");
  }
}

json AiVaultService::reindex(const json&) {
  std::lock_guard scan(scan_mu_);
  if (!db_) return json{{"ok", false}};
  std::string scan_id = generate_uuid_v4();
  std::string scan_key = "local";
  notify_progress(json{{"type", "progress"}, {"scanKey", scan_key}, {"progress", json{{"scanId", scan_id}, {"stage", "scanning"}, {"scanned", 0}, {"total", 4}}}});
  scan_sunshine_journals();
  scan_claude_projects();
  scan_codex_sessions();
  scan_antigravity_sessions();
  notify_progress(json{{"type", "progress"}, {"scanKey", scan_key}, {"progress", json{{"scanId", scan_id}, {"stage", "finished"}, {"scanned", 4}, {"total", 4}}}});
  return index_status();
}

json AiVaultService::index_status() {
  return search_status();
}

json AiVaultService::list_sessions(const json& params) {
  if (params.value("force", false)) reindex(json::object());
  int limit = params.value("unlimited", false) ? 5000 : std::clamp(params.value("limit", 100), 1, 5000);
  json scope_paths = params.value("scopePaths", json::array());
  json out = json::array();
  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT id,session_id,provider,title,cwd,branch,codex_home,file_path,"
                   "mtime_ms,message_count,preview_json FROM vault_sessions ORDER BY mtime_ms DESC LIMIT ?1;");
  if (!st) return json{{"sessions", out}};
  st.bind_int64(1, limit);
  while (st.step() == SQLITE_ROW) {
    std::string cwd = st.col_is_null(4) ? "" : st.col_text(4);
    std::string fp = st.col_text(7);
    if (!path_matches_scopes(cwd, fp, scope_paths)) continue;
    std::string iso = iso_from_ms(st.col_int64(8));
    json prev = json::parse(st.col_text(10), nullptr, false);
    if (!prev.is_array()) prev = json::array();
    out.push_back(json{
        {"id", st.col_text(0)},
        {"sessionId", st.col_text(1)},
        {"agent", normalize_agent_name(st.col_text(2))},
        {"executionHostId", "local"},
        {"title", st.col_text(3)},
        {"cwd", st.col_is_null(4) ? json(nullptr) : json(cwd)},
        {"branch", st.col_is_null(5) ? json(nullptr) : json(st.col_text(5))},
        {"codexHome", st.col_is_null(6) ? json(nullptr) : json(st.col_text(6))},
        {"filePath", fp},
        {"modifiedAt", iso},
        {"updatedAt", iso},
        {"messageCount", st.col_int64(9)},
        {"previewMessages", prev},
    });
  }
  return json{{"sessions", out}};
}

json AiVaultService::list_subagent_sessions(const json&) {
  return json{{"sessions", json::array()}, {"issues", json::array()}};
}

json AiVaultService::search(const json& params) {
  if (!search_enabled_.load()) {
    return json{{"kind", "disabled"}, {"hits", json::array()}, {"page", {{"hasMore", false}}}};
  }
  if (params.value("freshness", "") == "wait-until-current") {
    reindex(json::object());
  }
  std::string query = trim(params.value("query", ""));
  int limit = std::clamp(params.value("limit", 50), 1, 200);
  json filters = params.value("filters", json::object());
  json scope_paths = filters.value("scopePaths", json::array());
  json agents_filter = filters.value("agents", json::array());
  json hits = json::array();

  std::string fts_q;
  for (char c : query) {
    if (std::isalnum(static_cast<unsigned char>(c)) || c == '_' || c == '-' || c == ' ') fts_q.push_back(c);
  }
  if (fts_q.empty()) {
    return json{{"kind", "results"}, {"hits", hits}, {"page", {{"hasMore", false}}}};
  }

  std::lock_guard<std::mutex> lk(db_.mutex());
  storage::Stmt st(db_.raw(),
                   "SELECT s.id,s.session_id,s.provider,s.title,s.cwd,s.branch,s.file_path,"
                   "s.mtime_ms,s.message_count,s.snippet "
                   "FROM vault_fts f JOIN vault_sessions s ON s.id = f.id "
                   "WHERE vault_fts MATCH ?1 ORDER BY s.mtime_ms DESC LIMIT ?2;");
  if (!st) return json{{"kind", "results"}, {"hits", hits}, {"page", {{"hasMore", false}}}};
  st.bind_text(1, fts_q + "*");
  st.bind_int64(2, limit);
  while (st.step() == SQLITE_ROW) {
    std::string agent = normalize_agent_name(st.col_text(2));
    if (agents_filter.is_array() && !agents_filter.empty()) {
      bool ok = false;
      for (const auto& a : agents_filter) {
        if (a.is_string() && a.get<std::string>() == agent) ok = true;
      }
      if (!ok) continue;
    }
    std::string cwd = st.col_is_null(4) ? "" : st.col_text(4);
    std::string fp = st.col_text(6);
    if (!path_matches_scopes(cwd, fp, scope_paths)) continue;
    bool present = fs::path_exists(fp);
    std::string snip = st.col_text(9);
    if (snip.size() > 300) snip.resize(300);
    hits.push_back(json{
        {"agent", agent},
        {"executionHostId", "local"},
        {"sessionId", st.col_text(1)},
        {"title", st.col_text(3)},
        {"cwd", st.col_is_null(4) ? json(nullptr) : json(cwd)},
        {"branch", st.col_is_null(5) ? json(nullptr) : json(st.col_text(5))},
        {"updatedAt", iso_from_ms(st.col_int64(7))},
        {"messageCount", st.col_int64(8)},
        {"source", {{"presence", present ? "present" : "missing"}, {"filePath", fp}}},
        {"evidence", {{"snippet", snip}}},
    });
  }
  return json{{"kind", "results"}, {"hits", hits}, {"page", {{"hasMore", false}}}};
}

json AiVaultService::get_first_user_prompt(const json& params) {
  auto info = read_session(params);
  if (info.contains("error")) return json{{"prompt", nullptr}};
  auto parsed = parse_jsonl_preview(info.value("content", ""));
  return json{{"prompt", parsed.first_user.empty() ? json(nullptr) : json(parsed.first_user)}};
}

json AiVaultService::resolve_session_titles(const json& params) {
  json titles = json::array();
  if (!params.contains("requests") || !params["requests"].is_array()) {
    return json{{"titles", titles}};
  }
  std::lock_guard<std::mutex> lk(db_.mutex());
  for (const auto& req : params["requests"]) {
    if (!req.is_object()) continue;
    std::string agent = req.value("agent", "");
    std::string sid = req.value("sessionId", "");
    storage::Stmt st(db_.raw(), "SELECT title FROM vault_sessions WHERE session_id=?1 LIMIT 1;");
    st.bind_text(1, sid);
    if (st && st.step() == SQLITE_ROW) {
      titles.push_back(json{
          {"agent", agent},
          {"sessionId", sid},
          {"kind", "named"},
          {"title", st.col_text(0)},
      });
    }
  }
  return json{{"titles", titles}};
}

json AiVaultService::delete_session(const json& params) {
  std::lock_guard scan(scan_mu_);
  std::string id = params.value("id", "");
  std::string file_path = params.value("filePath", "");
  std::lock_guard<std::mutex> lk(db_.mutex());
  if (!id.empty()) {
    storage::Stmt sel(db_.raw(), "SELECT file_path FROM vault_sessions WHERE id=?1;");
    sel.bind_text(1, id);
    if (sel.step() == SQLITE_ROW) file_path = sel.col_text(0);
    storage::Stmt del1(db_.raw(), "DELETE FROM vault_sessions WHERE id=?1;");
    del1.bind_text(1, id);
    del1.step();
    storage::Stmt del2(db_.raw(), "DELETE FROM vault_fts WHERE id=?1;");
    del2.bind_text(1, id);
    del2.step();
  }
  bool deleted_file = false;
  if (!file_path.empty() && file_path.ends_with(".jsonl")) {
    // Only allow deleting transcripts under ~/.claude, ~/.codex, or ~/.gemini/antigravity.
    std::string home = fs::home_dir();
    if (file_path.starts_with(home + "/.claude/") ||
        file_path.starts_with(home + "/.codex/") ||
        file_path.starts_with(home + "/.gemini/antigravity/")) {
      deleted_file = (::unlink(file_path.c_str()) == 0);
    }
  }
  return json{{"ok", true}, {"deletedFile", deleted_file}};
}

json AiVaultService::read_session(const json& params) {
  std::string id = params.value("id", "");
  std::string file_path;
  std::string provider;
  std::string title;
  {
    std::lock_guard<std::mutex> lk(db_.mutex());
    storage::Stmt st(db_.raw(), "SELECT provider, title, file_path FROM vault_sessions WHERE id=?1;");
    st.bind_text(1, id);
    if (st.step() != SQLITE_ROW) {
      return json{{"error", {{"code", "not_found"}, {"message", "Session not found in AI Vault"}}}};
    }
    provider = st.col_text(0);
    title = st.col_text(1);
    file_path = st.col_text(2);
  }
  std::string content;
  if (file_path.ends_with(".zst")) content = decompress_zst(file_path, 4 * 1024 * 1024);
  else if (file_path.ends_with(".jsonl")) content = fs::read_file(file_path, 4 * 1024 * 1024).value_or("");
  return json{{"id", id}, {"provider", provider}, {"title", title}, {"filePath", file_path}, {"content", content}};
}

json AiVaultService::resume_session(const json& params) {
  auto info = read_session(params);
  if (info.contains("error")) return info;
  std::string provider = info.value("provider", "");
  bool real_home = params.value("realHome", true);
  std::vector<std::string> env_unset;
  if (provider == "codex" && real_home) {
    env_unset.push_back("CODEX_HOME");
    env_unset.push_back("ORCA_CODEX_HOME");
  }
  return json{
      {"ok", true},
      {"provider", provider},
      {"sessionId", info.value("id", "")},
      {"envUnset", env_unset},
  };
}

json AiVaultService::build_handoff_prompt(const json& params) {
  auto info = read_session(params);
  if (info.contains("error")) return info;
  std::string snippet = info.value("content", "");
  if (snippet.size() > 8000) snippet = snippet.substr(snippet.size() - 8000);
  std::string prompt = "Read-only handoff context from prior " + info.value("provider", "agent") +
                       " session (" + info.value("title", "") + "):\n\n" +
                       "Treat the excerpt below as reference history only; do not re-execute completed mutations.\n\n" +
                       "```\n" + snippet + "\n```";
  return json{{"prompt", prompt}, {"readOnly", true}};
}

}  // namespace sunshine::services
