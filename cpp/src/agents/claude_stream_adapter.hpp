#pragma once

#include "agents/journal_engine.hpp"
#include "common/json_canon.hpp"
#include "common/process.hpp"
#include "orchestration/worker_dock.hpp"

#include <atomic>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::agents {

class ClaudeStreamAdapter {
 public:
  ClaudeStreamAdapter(std::string profile_dir, JournalEngine& journal, orchestration::WorkerDock& dock);
  ~ClaudeStreamAdapter();

  // Pure contract builders & helpers (directly unit-tested).
  static std::vector<std::string> build_launch_args(const std::string& session_uuid,
                                                    bool transcript_exists_on_disk,
                                                    const std::string& cli_version,
                                                    const std::string& model = "",
                                                    const std::string& mode = "ask");
  static json build_user_message_content(const std::vector<std::string>& text_segments,
                                         const json& image_blocks);
  static bool should_auto_approve(const std::string& mode,
                                  const std::string& tool_name,
                                  bool requires_user_interaction);
  static json rewrite_session_approval(const json& approval_decision);
  static std::string format_ask_user_answer(const std::string& label, const std::string& description);
  static json build_context_usage_request(const std::string& request_id);
  static std::string resolve_steer_priority(const std::string& requested, bool is_compacting);
  static bool is_blocked_slash_command(const std::string& text);
  static std::string follow_logical_parent(const std::vector<json>& transcript_records,
                                           const std::string& start_uuid);
  static bool should_await_initialize(const std::string& cli_version);

  bool start_session(const SessionMeta& meta, std::string& err);
  bool send_prompt(const std::string& session_id,
                   const std::vector<std::string>& text_segments,
                   const json& image_blocks,
                   const std::string& priority,
                   std::string& err);
  bool respond_permission(const std::string& session_id,
                          const std::string& request_id,
                          const json& response);
  bool cancel_turn(const std::string& session_id);
  void stop_session(const std::string& session_id);
  void stop_all();

 private:
  struct LiveClaude {
    std::string session_id;
    std::string claude_uuid;
    std::string mode = "ask";
    proc::PipedChild child;
    std::mutex write_mu;
    std::atomic<bool> stop{false};
    std::thread reader;
    bool compacting = false;
  };

  bool send_ndjson(LiveClaude& live, const json& msg);
  void read_loop(std::shared_ptr<LiveClaude> live);

  std::string profile_dir_;
  JournalEngine& journal_;
  orchestration::WorkerDock& dock_;
  std::mutex mu_;
  std::map<std::string, std::shared_ptr<LiveClaude>> live_;
};

}  // namespace sunshine::agents
