#pragma once

#include "common/json_canon.hpp"
#include "storage/sqlite_db.hpp"

#include <condition_variable>
#include <cstdint>
#include <functional>
#include <list>
#include <map>
#include <atomic>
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
  std::string tab_id;
  std::string system_prompt;
  std::string state = "idle";  // "idle" | "working" | "waiting_input" | "compacting" | "error"
  std::string mode = "ask";
  bool planning = false;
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
  bool bind_legacy_tab(const std::string& sid, const std::string& tab_id);
  std::optional<SessionMeta> get_session(const std::string& session_id);
  std::vector<SessionMeta> list_sessions(const std::string& worktree_id = "");
  bool update_options(const SessionMeta& meta);
  int64_t fence(int64_t epoch) const { return generation_ + epoch; }
  json return_signed_out(const SessionMeta& meta, const std::string& id, const json& body,
                         const std::string& error, bool from_queue);
  json begin_turn(const std::string& session_id, const std::string& request_id,
                  const json& body, bool steer = false);
  void settle_steers(const std::string& sid, bool advance, const std::string& outcome,
                      const std::string& error = "");
  void set_retry_activity(const std::string& session_id, json activity);
  void identify_turn(const std::string& session_id, const std::string& provider_id);
  void finish_turn(const std::string& session_id, const std::string& outcome,
                   const std::string& error = "");
  void fail_session(const std::string& session_id, const std::string& error);
  json last_reply(const std::string& session_id);
  json latest_turn(const std::string& session_id);
  json request_status(const std::string& request_id, const std::string& session_id = "");
  void wake_waits();
  json wait_for_request(const std::string& request_id, int timeout_ms, const std::atomic<bool>* cancel = nullptr);
  void stop_waits();
  void reject_request(const std::string& sid, const std::string& id, const std::string& reason);
  void publish(const std::string& session_id, const json& items = json::array(),
               const json& submissions = json::array());
  json snapshot(const std::string& session_id);
  void open_prompt(const std::string& session_id, const std::string& item_id, const json& body,
                   const std::function<void()>& register_approval);
  bool answer_prompt(const std::string& session_id, const std::string& item_id, const json& answer,
                     const std::function<bool(const json&)>& reply);
  void resolve_prompt(const std::string& session_id, const std::string& item_id, const json& answer,
                      bool cancelled = false);
  void update_stream(const std::string& session_id, const std::string& item_id,
                     const std::string& text, bool completed, const json& checkpoint = nullptr);
  bool delete_session(const std::string& session_id);
  bool update_session_state(const std::string& session_id, const std::string& state);
  bool update_resume_cursor(const std::string& session_id, const json& cursor);
  bool set_live_text_shown(const std::string& session_id, bool shown);
  bool is_live_text_shown(const std::string& session_id);

  // Append strictly ordered by (sequence, sequence_index).
  json append_item(const std::string& session_id,
                   const std::string& item_id,
                   const json& body,
                   int sequence_index = 0, const json& checkpoint = nullptr);
  json get_item(const std::string& session_id, const std::string& item_id);
  json history(const json& params);
  json current_requests(const std::string& session_id);

  // Follow-up queue + 10s edit-hold lease.
  json enqueue_message(const std::string& session_id, const json& msg);
  json list_queued_messages(const std::string& session_id, bool with_options = false);
  json update_queued_message(const std::string& session_id, const std::string& id, const json& patch);
  json delete_queued_message(const std::string& session_id, const std::string& id);
  json move_queued_message(const std::string& session_id, const std::string& id, int to_index);
  json hold_queued_message(const std::string& sid, const std::string& id, const json& params);
  int64_t hold_remaining(const std::string& sid, const std::string& id);
  std::string queue_pause(const std::string& sid);
  bool pause_queue(const std::string& sid, const std::string& reason);
  std::string original_source(const std::string& source, int64_t sequence);
  bool copy_history(const std::string& source, const std::string& dest, const std::string& through, int64_t epoch);
  json checkpoint_cursor(const SessionMeta& source, int64_t through);
  std::string portable_history(const SessionMeta& source, int64_t through);
  bool consume_history(const std::string& sid, int64_t through);
  json clear_context(const std::string& sid, const std::string& operation);
  int64_t context_floor(const std::string& sid);
  json rewind_target(const std::string& sid, const std::string& target);
  json rewind_session(const std::string& session_id, const std::string& before_turn_id, const json& cursor);
  json rewind_checkpoint(const std::string& session_id, const std::string& turn_id);

  // Subscriptions.
  uint64_t subscribe(const std::string& session_id, std::function<void(const json&)> cb);
  void unsubscribe(uint64_t sub_id);
  void emit_live_delta(const std::string& session_id, const std::string& item_id, const std::string& delta, bool is_tool_output = false);
  uint64_t subscribe_status(std::function<void(const json&)> cb);
  void unsubscribe_status(uint64_t sub_id);

 private:
  json write_item(const std::string& session_id, const std::string& item_id, const json& body,
                  int index, const json& checkpoint, const std::function<void()>& on_prompt_ready);
  bool ensure_schema();
  std::recursive_mutex events_mu_;
  int64_t generation_ = 0;
  std::condition_variable waits_;
  std::mutex wait_mu_;
  bool stopping_ = false;
  void record_request(const std::string& sid, const std::string& request_id, const std::string& turn,
                      const std::string& state, const json& submission);
  json pending_items(const std::string& sid);
  json read_row(storage::Stmt& st, int64_t epoch);
  json retry_activity(const std::string& session_id);
  json frame_fields(const SessionMeta& session);
  void notify_reset(const std::string& sid);
  void notify_session(const std::string& session_id, const json& event);
  void notify_status(const std::string& session_id, const std::string& state);

  std::string profile_dir_;
  std::string db_path_;
  storage::SqliteDb db_;
  std::mutex sub_mu_;
  uint64_t next_sub_ = 1;
  std::map<uint64_t, std::pair<std::string, std::function<void(const json&)>>> subs_;
  std::map<uint64_t, std::function<void(const json&)>> status_subs_;
  struct EditLease { std::string owner; int64_t until; };
  std::map<std::pair<std::string, std::string>, EditLease> leases_;
  std::map<std::string, std::string> pause_reasons_;
  std::map<std::string, json> retry_activities_;
  std::map<std::string, DeltaAppendCache> delta_caches_;
};

}  // namespace sunshine::agents
