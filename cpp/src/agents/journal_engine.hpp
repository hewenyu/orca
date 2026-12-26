#pragma once

#include "common/json_canon.hpp"
#include "storage/sqlite_db.hpp"

#include <cstdint>
#include <functional>
#include <list>
#include <map>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace sunshine::agents {

struct SessionMeta {
  std::string session_id;
  std::string provider;  // "antigravity" | "codex" | "claude"
  std::string worktree_id;
  std::string cwd;
  std::string title;
  std::string state = "idle";  // "idle" | "working" | "waiting_input" | "compacting" | "error"
  std::string mode = "ask";    // "ask" | "plan" | "auto" | "full-access"
  std::string model;
  std::string effort;
  json resume_cursor = json::object();
  int64_t epoch = 1;
  int64_t next_seq = 1;
  bool live_text_shown = true;
  int64_t created_at = 0;
  int64_t updated_at = 0;
};

// LRU cache for textAppend / toolOutputAppend delta coalescing (cap 8 / 16).
class DeltaAppendCache {
 public:
  explicit DeltaAppendCache(bool enable_tool_output_append = true)
      : capacity_(enable_tool_output_append ? 16 : 8) {}

  bool append(const std::string& item_key, std::string_view delta, uint64_t expected_base_len, std::string& full_out);
  void seed(const std::string& item_key, const std::string& text);
  void clear();
  void evict_turn_items(const std::vector<std::string>& keys);
  size_t capacity() const { return capacity_; }
  size_t size() const { return map_.size(); }

 private:
  size_t capacity_;
  std::list<std::string> lru_;
  std::map<std::string, std::string> map_;
};

class JournalEngine {
 public:
  explicit JournalEngine(std::string profile_dir);
  bool open();

  // Canonical SHA-256 request fingerprint helpers (Pitfall #3).
  static std::string compute_envelope_fingerprint(const std::string& method, const json& params);

  std::optional<json> lookup_envelope(const std::string& client_op_id, const std::string& fingerprint);
  void save_envelope(const std::string& client_op_id, const std::string& fingerprint, const json& response);

  bool upsert_session(const SessionMeta& meta);
  std::optional<SessionMeta> get_session(const std::string& session_id);
  std::vector<SessionMeta> list_sessions(const std::string& worktree_id = "");
  bool delete_session(const std::string& session_id);
  bool update_session_state(const std::string& session_id, const std::string& state);
  bool update_resume_cursor(const std::string& session_id, const json& cursor);
  bool set_live_text_shown(const std::string& session_id, bool shown);
  bool is_live_text_shown(const std::string& session_id);

  // Append strictly ordered by (sequence, sequence_index).
  json append_item(const std::string& session_id,
                   const std::string& item_id,
                   const json& body,
                   int sequence_index = 0);
  json get_item(const std::string& session_id, const std::string& item_id);
  json history(const json& params);
  json current_requests(const std::string& session_id);

  // Follow-up queue + 10s edit-hold lease.
  json enqueue_message(const std::string& session_id, const json& msg);
  json list_queued_messages(const std::string& session_id);
  json update_queued_message(const std::string& session_id, const std::string& id, const json& patch);
  json delete_queued_message(const std::string& session_id, const std::string& id);
  json move_queued_message(const std::string& session_id, const std::string& id, int to_index);
  json hold_queued_message(const std::string& session_id, const std::string& id, int64_t lease_ms = 10000);
  std::optional<json> pop_next_queued_message(const std::string& session_id);

  // Fork & epoch-rotating rewind.
  json fork_session(const std::string& source_session_id,
                    const std::string& new_session_id,
                    const std::string& up_to_item_id);
  json rewind_session(const std::string& session_id, const std::string& before_turn_id);
  json rewind_checkpoint(const std::string& session_id, const std::string& turn_id);

  // Subscriptions.
  uint64_t subscribe(const std::string& session_id, std::function<void(const json&)> cb);
  void unsubscribe(uint64_t sub_id);
  void emit_live_delta(const std::string& session_id, const std::string& item_id, const std::string& delta, bool is_tool_output = false);
  uint64_t subscribe_status(std::function<void(const json&)> cb);
  void unsubscribe_status(uint64_t sub_id);

 private:
  void ensure_schema();
  void notify_session(const std::string& session_id, const json& event);
  void notify_status(const std::string& session_id, const std::string& state);

  std::string profile_dir_;
  std::string db_path_;
  storage::SqliteDb db_;
  std::mutex sub_mu_;
  uint64_t next_sub_ = 1;
  std::map<uint64_t, std::pair<std::string, std::function<void(const json&)>>> subs_;
  std::map<uint64_t, std::function<void(const json&)>> status_subs_;
  std::map<std::string, int64_t> edit_hold_until_ms_;
  std::map<std::string, DeltaAppendCache> delta_caches_;
};

}  // namespace sunshine::agents
