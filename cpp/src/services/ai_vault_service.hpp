#pragma once

#include "common/json_canon.hpp"
#include "storage/sqlite_db.hpp"
#include "services/vault_transcript.hpp"

#include <atomic>
#include <functional>
#include <map>
#include <mutex>
#include <set>
#include <string>
#include <vector>

namespace sunshine::services {

class AiVaultService {
 public:
  explicit AiVaultService(std::string profile_dir);
  bool open();

  json search_status();
  json set_search_enabled(const json& params);
  json clear_search_index();
  json get_scan_progress();
  uint64_t subscribe_scan_progress(std::function<void(const json&)> cb);
  void unsubscribe_scan_progress(uint64_t id);

  json index_status();
  json search(const json& params);
  json list_sessions(const json& params);
  json list_subagent_sessions(const json& params);
  json get_first_user_prompt(const json& params);
  json resolve_session_titles(const json& params);
  json delete_session(const json& params);
  json read_session(const json& params);
  json reindex(const json& params);
  json resume_session(const json& params);
  json build_handoff_prompt(const json& params);

 private:
  bool ensure_schema();
  json lookup_session(const json& params);
  void notify_progress(const json& state);
  void scan_file(const std::string& agent, const std::string& path, const std::string& source_id,
                 const std::string& codex_home = "", const std::string& cwd = "", const std::string& title = "");
  void prune_files();
  std::optional<vault::Source> current_file(const json& entry);
  void scan_claude_projects();
  void scan_codex_sessions();
  void scan_antigravity_sessions();
  void scan_sunshine_journals();
  void scan_node_journal();
  json read_node_journal(json entry);
  bool owned_source(const std::string& provider, const std::string& sid, const std::string& path) const;
  void remove_index_entry(const std::string& id);
  bool current_entry(const std::string& id, int64_t mtime_ms, const std::string& prefix_hash);
  void upsert_session(const std::string& id,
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
                      const std::string& preview_json);

  std::string profile_dir_;
  std::string db_path_;
  storage::SqliteDb db_;
  std::atomic<bool> search_enabled_{false};
  std::mutex scan_mu_;
  std::set<std::pair<std::string, std::string>> chat_sources_;
  std::atomic<bool> scanned_{false};
  std::atomic<bool> include_ide_{false};
  std::mutex sub_mu_;
  uint64_t next_sub_ = 1;
  std::map<uint64_t, std::function<void(const json&)>> progress_subs_;
  json last_progress_{{"phase", "idle"}, {"scanned", 0}, {"total", 0}};
};

}  // namespace sunshine::services
