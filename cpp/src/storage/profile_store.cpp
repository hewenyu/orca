#include "storage/profile_store.hpp"

#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <map>
#include <vector>

namespace sunshine::storage {

namespace {

void flatten_parts(const json& node, int depth, std::vector<std::string>& path,
                   std::map<std::string, json>& out) {
  if (depth == 0 || !node.is_object()) {
    out[json(path).dump()] = node;
    return;
  }
  for (auto it = node.begin(); it != node.end(); ++it) {
    path.push_back(it.key());
    flatten_parts(it.value(), depth - 1, path, out);
    path.pop_back();
  }
}

void insert_nested(json& root, const std::vector<std::string>& path, const json& val) {
  json* cur = &root;
  for (size_t i = 0; i + 1 < path.size(); ++i) {
    if (!cur->is_object()) *cur = json::object();
    cur = &(*cur)[path[i]];
  }
  if (!path.empty()) {
    if (!cur->is_object()) *cur = json::object();
    (*cur)[path.back()] = val;
  }
}

}  // namespace

ProfileStore::ProfileStore(std::string profile_dir)
    : profile_dir_(std::move(profile_dir)),
      db_path_(fs::join_path(profile_dir_, "profile-state.db")) {}

bool ProfileStore::open() {
  if (!fs::ensure_dir(profile_dir_, 0700)) return false;
  if (!db_.open(db_path_)) return false;
  std::lock_guard<std::mutex> lock(db_.mutex());
  static const char* kSchema = R"SQL(
    CREATE TABLE IF NOT EXISTS profile_state_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_state_documents (
      domain TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      revision INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_state_document_parts_meta (
      domain TEXT PRIMARY KEY,
      split_depth INTEGER NOT NULL,
      root_kind TEXT NOT NULL,
      revision INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_state_document_parts (
      domain TEXT NOT NULL,
      part_key TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (domain, part_key)
    );
    INSERT OR IGNORE INTO profile_state_meta (key, value) VALUES ('schema_version', '3');
    INSERT OR IGNORE INTO profile_state_meta (key, value) VALUES ('revision', '0');
  )SQL";
  if (!db_.exec(kSchema)) return false;
  fs::write_secure_file_atomic(db_path_ + ".authority", "sqlite\n");
  return true;
}

int64_t ProfileStore::revision() const {
  std::lock_guard<std::mutex> lock(db_.mutex());
  Stmt s(db_.raw(), "SELECT value FROM profile_state_meta WHERE key='revision'");
  if (s && s.step() == SQLITE_ROW) {
    try { return std::stoll(s.col_text(0)); } catch (...) {}
  }
  return 0;
}

json ProfileStore::load_document(const std::string& domain, const json& fallback) {
  std::lock_guard<std::mutex> lock(db_.mutex());
  Stmt s(db_.raw(), "SELECT payload_json FROM profile_state_documents WHERE domain=?");
  if (!s) return fallback;
  s.bind_text(1, domain);
  if (s.step() == SQLITE_ROW) {
    try {
      return json::parse(s.col_text(0));
    } catch (...) {
      return fallback;
    }
  }
  return fallback;
}

bool ProfileStore::save_document(const std::string& domain, const json& value) {
  std::string payload = value.dump();
  std::string hash = crypto::sha256_hex(payload);
  int64_t now = now_epoch_ms();
  std::lock_guard<std::mutex> lock(db_.mutex());
  Stmt cur(db_.raw(), "SELECT content_hash FROM profile_state_documents WHERE domain=?");
  if (cur) {
    cur.bind_text(1, domain);
    if (cur.step() == SQLITE_ROW && cur.col_text(0) == hash) return true;
  }
  db_.exec("BEGIN IMMEDIATE;");
  Stmt rev_q(db_.raw(), "SELECT value FROM profile_state_meta WHERE key='revision'");
  int64_t rev = 1;
  if (rev_q && rev_q.step() == SQLITE_ROW) {
    try { rev = std::stoll(rev_q.col_text(0)) + 1; } catch (...) {}
  }
  Stmt up_meta(db_.raw(), "INSERT OR REPLACE INTO profile_state_meta(key,value) VALUES('revision',?)");
  if (up_meta) { up_meta.bind_text(1, std::to_string(rev)); up_meta.step(); }
  Stmt up(db_.raw(),
          "INSERT OR REPLACE INTO profile_state_documents(domain,payload_json,content_hash,revision,updated_at) "
          "VALUES(?,?,?,?,?)");
  if (!up) {
    db_.exec("ROLLBACK;");
    return false;
  }
  up.bind_text(1, domain);
  up.bind_text(2, payload);
  up.bind_text(3, hash);
  up.bind_int64(4, rev);
  up.bind_int64(5, now);
  bool ok = (up.step() == SQLITE_DONE);
  db_.exec(ok ? "COMMIT;" : "ROLLBACK;");
  return ok;
}

json ProfileStore::load_parts_document(const std::string& domain, int /*split_depth*/) {
  json root = json::object();
  std::lock_guard<std::mutex> lock(db_.mutex());
  Stmt s(db_.raw(), "SELECT part_key, payload_json FROM profile_state_document_parts WHERE domain=?");
  if (!s) return root;
  s.bind_text(1, domain);
  while (s.step() == SQLITE_ROW) {
    try {
      auto path = json::parse(s.col_text(0)).get<std::vector<std::string>>();
      auto val = json::parse(s.col_text(1));
      insert_nested(root, path, val);
    } catch (...) {
    }
  }
  return root;
}

bool ProfileStore::save_parts_document(const std::string& domain, int split_depth, const json& root) {
  std::map<std::string, json> parts;
  std::vector<std::string> path;
  if (root.is_object()) flatten_parts(root, split_depth, path, parts);
  int64_t now = now_epoch_ms();

  std::lock_guard<std::mutex> lock(db_.mutex());
  std::map<std::string, std::string> existing;
  Stmt q(db_.raw(), "SELECT part_key, content_hash FROM profile_state_document_parts WHERE domain=?");
  if (q) {
    q.bind_text(1, domain);
    while (q.step() == SQLITE_ROW) {
      existing[q.col_text(0)] = q.col_text(1);
    }
  }
  bool changed = false;
  db_.exec("BEGIN IMMEDIATE;");
  Stmt up(db_.raw(),
          "INSERT OR REPLACE INTO profile_state_document_parts(domain,part_key,payload_json,content_hash,updated_at) "
          "VALUES(?,?,?,?,?)");
  for (const auto& [k, v] : parts) {
    std::string payload = v.dump();
    std::string h = crypto::sha256_hex(payload);
    auto it = existing.find(k);
    if (it != existing.end() && it->second == h) {
      existing.erase(it);
      continue;
    }
    if (it != existing.end()) existing.erase(it);
    changed = true;
    up.reset();
    up.bind_text(1, domain);
    up.bind_text(2, k);
    up.bind_text(3, payload);
    up.bind_text(4, h);
    up.bind_int64(5, now);
    if (up.step() != SQLITE_DONE) {
      db_.exec("ROLLBACK;");
      return false;
    }
  }
  Stmt del(db_.raw(), "DELETE FROM profile_state_document_parts WHERE domain=? AND part_key=?");
  for (const auto& [stale_key, _] : existing) {
    changed = true;
    del.reset();
    del.bind_text(1, domain);
    del.bind_text(2, stale_key);
    if (del.step() != SQLITE_DONE) {
      db_.exec("ROLLBACK;");
      return false;
    }
  }
  if (changed) {
    Stmt rev_q(db_.raw(), "SELECT value FROM profile_state_meta WHERE key='revision'");
    int64_t rev = 1;
    if (rev_q && rev_q.step() == SQLITE_ROW) {
      try { rev = std::stoll(rev_q.col_text(0)) + 1; } catch (...) {}
    }
    Stmt up_m(db_.raw(), "INSERT OR REPLACE INTO profile_state_meta(key,value) VALUES('revision',?)");
    up_m.bind_text(1, std::to_string(rev));
    up_m.step();
    Stmt pm(db_.raw(),
            "INSERT OR REPLACE INTO profile_state_document_parts_meta(domain,split_depth,root_kind,revision,updated_at) "
            "VALUES(?,?,'object',?,?)");
    pm.bind_text(1, domain);
    pm.bind_int64(2, split_depth);
    pm.bind_int64(3, rev);
    pm.bind_int64(4, now);
    pm.step();
  }
  db_.exec("COMMIT;");
  return true;
}

}  // namespace sunshine::storage
