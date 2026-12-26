#include "services/ai_vault_service.hpp"

#include "common/fs_atomic.hpp"
#include "services/vault_transcript.hpp"

namespace sunshine::services {

void AiVaultService::remove_index_entry(const std::string& id) {
  std::lock_guard lock(db_.mutex());
  for (const auto* sql : {"DELETE FROM vault_fts WHERE id=?1", "DELETE FROM vault_sessions WHERE id=?1"}) {
    storage::Stmt del(db_.raw(), sql);
    if (!del) return;
    del.bind_text(1, id);
    del.step();
  }
}

bool AiVaultService::owned_source(const std::string& provider, const std::string& sid,
                                  const std::string& path) const {
  return chat_sources_.contains({provider, sid}) || chat_sources_.contains({provider, path}) ||
         (path.ends_with(".jsonl.zst") && chat_sources_.contains({provider, path.substr(0, path.size() - 4)}));
}

void AiVaultService::scan_sunshine_journals() {
  const auto path = fs::join_path(profile_dir_, "agent-journals.db");
  storage::SqliteDb journal;
  if (!journal.open(path, true) || !journal.exec("BEGIN")) return;
  storage::Stmt sources(journal.raw(), "SELECT provider,source FROM chat_sources");
  if (!sources) return;
  decltype(chat_sources_) owners;
  int rc;
  while ((rc = sources.step()) == SQLITE_ROW) owners.emplace(sources.col_text(0), sources.col_text(1));
  if (rc != SQLITE_DONE) return;
  chat_sources_ = std::move(owners);
  storage::Stmt rows(journal.raw(),
      "SELECT session_id,provider,title,cwd,updated_at,worktree_id,epoch,next_seq FROM sessions "
      "WHERE worktree_id<>'' ORDER BY updated_at DESC");
  if (!rows) return;
  std::set<std::string> ids;
  while ((rc = rows.step()) == SQLITE_ROW) {
    auto sid = rows.col_text(0);
    auto id = "sunshine:" + sid;
    ids.insert(id);
    auto updated = rows.col_int64(4);
    auto key = std::to_string(rows.col_int64(6)) + "/" + std::to_string(rows.col_int64(7));
    if (current_entry(id, updated, key)) continue;
    auto transcript = vault::journal(journal.raw(), sid, false);
    if (!transcript) continue;
    auto metadata = transcript->metadata();
    metadata["structuredSession"] = {{"sessionId", sid}, {"workspaceId", rows.col_text(5)}};
    auto title = rows.col_text(2);
    auto provider = rows.col_text(1);
    if (provider == "agy") provider = "antigravity";
    upsert_session(id, sid, provider, title.empty() ? sid : title, rows.col_text(3), "", "", path,
                   updated, transcript->count, key, transcript->search_text, metadata.dump());
  }
  if (rc != SQLITE_DONE) return;
  std::vector<std::string> stale;
  {
    std::lock_guard lock(db_.mutex());
    storage::Stmt indexed(db_.raw(), "SELECT id,provider,session_id,file_path FROM vault_sessions");
    if (!indexed) return;
    while (indexed.step() == SQLITE_ROW) {
      auto id = indexed.col_text(0);
      if (id.starts_with("sunshine:") ? !ids.contains(id)
                                      : owned_source(indexed.col_text(1), indexed.col_text(2), indexed.col_text(3))) {
        stale.push_back(id);
      }
    }
  }
  for (const auto& id : stale) remove_index_entry(id);
}

}  // namespace sunshine::services
