#include "services/ai_vault_service.hpp"

#include "common/fs_atomic.hpp"
#include "services/vault_transcript.hpp"
#include "services/vault_agy.hpp"

#include <sys/stat.h>

#include <algorithm>
#include <cerrno>
#include <memory>

namespace sunshine::services {
namespace {

using vault::field;

bool checkpointed(const std::string& path) {
  for (auto suffix : {"-wal", "-journal"}) {
    struct stat st {};
    if (::lstat((path + suffix).c_str(), &st) == 0) {
      if (!S_ISREG(st.st_mode) || st.st_size != 0) return false;
    } else if (errno != ENOENT) {
      return false;
    }
  }
  return true;
}

std::string immutable_uri(const std::string& path) {
  std::string uri = "file:";
  for (char c : path) {
    if (c == '%') uri += "%25";
    else if (c == '?') uri += "%3F";
    else if (c == '#') uri += "%23";
    else uri += c;
  }
  return uri + "?immutable=1";
}

int read_only(void*, int op, const char*, const char* name, const char*, const char* source) {
  if (source) return SQLITE_DENY;
  if (op == SQLITE_SELECT || op == SQLITE_READ) return SQLITE_OK;
  if (op == SQLITE_FUNCTION && name &&
      (sqlite3_stricmp(name, "max") == 0 || sqlite3_stricmp(name, "coalesce") == 0)) return SQLITE_OK;
  return SQLITE_DENY;
}

struct Archive {
  std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db{nullptr, sqlite3_close};
  std::string signature;

  bool open(const std::string& path) {
    auto stamp = vault::stamp(path);
    if (!stamp || !checkpointed(path)) return false;
    sqlite3* raw = nullptr;
    int flags = SQLITE_OPEN_READONLY | SQLITE_OPEN_URI | SQLITE_OPEN_NOFOLLOW;
    int rc = sqlite3_open_v2(immutable_uri(path).c_str(), &raw, flags, nullptr);
    db.reset(raw);
    if (rc != SQLITE_OK) return false;
    if (sqlite3_db_config(raw, SQLITE_DBCONFIG_DEFENSIVE, 1, nullptr) != SQLITE_OK ||
        sqlite3_set_authorizer(raw, read_only, nullptr) != SQLITE_OK) return false;
    signature = stamp->signature;
    return true;
  }
};

constexpr const char* records =
    "SELECT r.session_id,r.record_json,c.epoch,c.last_activity_at FROM agent_session_records r "
    "JOIN journal_chat_state c ON c.session_id=r.session_id WHERE c.epoch IS NOT NULL "
    "AND (?1 IS NULL OR r.session_id=?1) AND NOT EXISTS (SELECT 1 FROM agent_session_store_meta m "
    "WHERE m.key='journal.forgotten-chat:' || r.session_id)";

int64_t timestamp(const json& obj, const char* key) {
  auto it = obj.find(key);
  return it != obj.end() && it->is_number_integer() ? it->get<int64_t>() : 0;
}

struct Header {
  std::string sid, agent, epoch, cwd, title;
  int64_t updated;

  bool load(const storage::Stmt& row) {
    sid = row.col_text(0);
    const auto record = json::parse(row.col_text(1), nullptr, false);
    if (sid.empty() || field(record, "sessionId") != sid || !record.contains("location")) return false;
    const auto& location = record["location"];
    if (field(location, "executionHostId") != "local" || !field(location, "wslDistro").empty()) return false;
    agent = field(record, "provider");
    if (agent != "claude" && agent != "codex" && agent != "antigravity") return false;
    epoch = row.col_text(2);
    if (epoch.empty()) return false;
    updated = std::max({row.col_int64(3), timestamp(record, "updatedAt"), timestamp(record, "createdAt")});
    title = field(record, "conversationName");
    cwd = field(record, "launchDirectory");
    if (cwd.empty() && field(location, "workspaceKind") == "git-worktree") {
      auto workspace = field(location, "workspaceId");
      auto split = workspace.find("::/");
      if (split != std::string::npos) cwd = workspace.substr(split + 2);
    }
    if (!cwd.starts_with('/')) cwd.clear();
    return true;
  }
};

std::optional<vault::Transcript> history(sqlite3* db, const Header& h, bool full) {
  storage::Stmt rows(db,
      "SELECT item_id,message_role,payload_json FROM journal_items WHERE session_id=?1 AND epoch=?2 "
      "AND hidden=0 AND root=1 AND kind='message' AND message_role IN ('user','assistant') "
      "AND sequence>COALESCE((SELECT MAX(sequence) FROM journal_items WHERE session_id=?1 AND epoch=?2 "
      "AND hidden=0 AND context_clear=1),0) ORDER BY ordinal");
  if (!rows) return std::nullopt;
  storage::Stmt tails(db, "SELECT text FROM journal_text_tail WHERE session_id=?1 AND epoch=?2 "
                         "AND item_id=?3 AND seq>?4 ORDER BY seq");
  rows.bind_text(1, h.sid);
  rows.bind_text(2, h.epoch);
  vault::Transcript result;
  int rc;
  while ((rc = rows.step()) == SQLITE_ROW) {
    const auto item = json::parse(rows.col_text(2), nullptr, false);
    if (field(item, "itemId") != rows.col_text(0) || !item.contains("body") ||
        !item.contains("revision") || !item["revision"].is_number_integer()) continue;
    const auto& body = item["body"];
    auto role = field(body, "role");
    if (field(body, "kind") != "message" || role != rows.col_text(1) ||
        !body.contains("blocks") || !body["blocks"].is_array()) continue;
    std::string text;
    size_t blocks = 0;
    for (const auto& block : body["blocks"]) {
      if (field(block, "type") != "text" || !block.contains("text") || !block["text"].is_string()) continue;
      if (blocks++) text += '\n';
      text += field(block, "text");
    }
    if (tails && role == "assistant" && blocks == 1) {
      tails.reset();
      tails.bind_text(1, h.sid);
      tails.bind_text(2, h.epoch);
      tails.bind_text(3, rows.col_text(0));
      tails.bind_int64(4, item["revision"].get<int64_t>());
      int tail_rc;
      while ((tail_rc = tails.step()) == SQLITE_ROW) text += tails.col_text(0);
      if (tail_rc != SQLITE_DONE) return std::nullopt;
    }
    if (role == "assistant" && rows.col_text(0).starts_with("legacy:antigravity:")) text = vault::agy_reply(text, true);
    result.append(role, text, full);
  }
  if (rc != SQLITE_DONE || !result.count) return std::nullopt;
  return result;
}

}  // namespace

void AiVaultService::scan_node_journal() {
  const auto path = fs::join_path(profile_dir_, "agent-session-domain.db");
  Archive archive;
  bool available = archive.open(path);
  std::set<std::string> stale, native;
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt rows(db_.raw(), available
        ? "SELECT id,session_id FROM vault_sessions WHERE id GLOB 'node:*' OR id GLOB 'sunshine:*'"
        : "SELECT id,session_id FROM vault_sessions WHERE id GLOB 'node:*'");
    if (!rows) return;
    while (rows.step() == SQLITE_ROW) {
      auto id = rows.col_text(0);
      if (id.starts_with("node:")) stale.insert(id);
      else native.insert(rows.col_text(1));
    }
  }
  if (available) {
    storage::Stmt rows(archive.db.get(), records);
    while (rows && rows.step() == SQLITE_ROW) {
      Header h;
      if (!h.load(rows) || native.contains(h.sid)) continue;
      auto id = "node:" + h.sid;
      if (!current_entry(id, h.updated, archive.signature)) {
        auto messages = history(archive.db.get(), h, false);
        if (!messages) continue;
        auto metadata = messages->metadata();
        metadata["legacyJournal"] = true;
        if (h.title.empty()) h.title = vault::prefix(messages->first_user, 120);
        upsert_session(id, h.sid, h.agent, h.title.empty() ? h.sid : h.title, h.cwd, "", "", path,
                       h.updated, messages->count, archive.signature, messages->search_text, metadata.dump());
      }
      stale.erase(id);
    }
  }
  for (const auto& id : stale) remove_index_entry(id);
}

json AiVaultService::read_node_journal(json entry) {
  const auto path = fs::join_path(profile_dir_, "agent-session-domain.db");
  const json missing{{"error", {{"code", "not_found"}, {"message", "Refresh the Node chat archive"}}}};
  Archive archive;
  if (field(entry, "filePath") != path || !archive.open(path) ||
      !field(entry, "signature").ends_with(":" + archive.signature)) return missing;
  storage::Stmt row(archive.db.get(), records);
  if (!row) return missing;
  row.bind_text(1, field(entry, "sessionId"));
  Header h;
  if (row.step() != SQLITE_ROW || !h.load(row) || h.agent != field(entry, "agent")) return missing;
  auto messages = history(archive.db.get(), h, true);
  if (!messages) return missing;
  entry["firstUserPrompt"] = messages->first_user;
  entry["content"] = vault::suffix(messages->handoff, 49152);
  entry["truncated"] = messages->truncated;
  return entry;
}

}  // namespace sunshine::services
