#pragma once

#include "agents/agent_interaction.hpp"
#include "common/json_canon.hpp"
#include "common/process.hpp"
#include "orchestration/worker_dock.hpp"

#include <map>
#include <mutex>
#include <set>
#include <string>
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
  static bool checkpoint_exists(const std::string& cwd, const json& cursor, const proc::ExecOptions& opts);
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

  bool start_session(const SessionMeta& meta, std::string& err, bool& signed_out, proc::ExecOptions opts);
  bool send_prompt(const std::string& session_id,
                   const std::vector<std::string>& text_segments,
                   const json& image_blocks,
                   const std::string& request, const json& body, bool steer,
                   json& submission, std::string& err);
  bool cancel_turn(const std::string& session_id);
  void stop_session(const std::string& session_id);
  void stop_all();

  bool running(const std::string& session_id) { return sessions_.running(session_id); }
  json info(const std::string& session_id) { return sessions_.info(session_id); }

 private:
  struct LiveClaude : AgentInteraction {
    using AgentInteraction::AgentInteraction;
    std::string claude_uuid;
    std::string message_id;
    std::string permission_request;
    std::map<std::string, std::string> tool_items;
    std::map<std::string, std::string> prompts;
    std::mutex turn_mu;
    std::set<std::string> pending_steers;
    bool held_abort = false;
    bool received_content = false;
    bool in_flight = false;

    void result(const json& frame);
    void end_turn(const std::string& outcome, const std::string& error = "");
  };

  void receive(const std::shared_ptr<LiveClaude>& live, const json& frame);
  void prompt(const std::shared_ptr<LiveClaude>& live, const json& frame);
  SessionPool<LiveClaude> sessions_;
  std::string profile_dir_;
  JournalEngine& journal_;
  orchestration::WorkerDock& dock_;
};

}  // namespace sunshine::agents
