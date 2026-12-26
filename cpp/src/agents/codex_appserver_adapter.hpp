#pragma once

#include "agents/agent_interaction.hpp"
#include "agents/codex_skills.hpp"
#include "common/json_canon.hpp"
#include "common/process.hpp"
#include "orchestration/worker_dock.hpp"

#include <atomic>
#include <condition_variable>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::agents {

class CodexAppServerAdapter {
 public:
  CodexAppServerAdapter(std::string profile_dir, JournalEngine& journal, orchestration::WorkerDock& dock);
  ~CodexAppServerAdapter();

  // Pure contract builders & helpers (directly unit-tested).
  static std::vector<std::string> build_launch_args(const std::vector<std::string>& disabled_hook_keys,
                                                    const std::vector<std::string>& extra_args = {});
  static json build_initialize_params();
  static json build_thread_policy(const std::string& mode);
  static json build_revert_request(int id, const std::string& thread_id, const std::string& before_turn_id);
  static bool can_disable_mcp_for_readonly(const json& config_read_resp,
                                           std::vector<std::string>& disable_overrides,
                                           std::string& err);
  static bool should_retry_thread_error(const std::string& err_msg);
  static std::string patch_config_toml_trusted_hash(const std::string& existing_toml,
                                                    const std::string& hook_key,
                                                    const std::string& sha256_hex,
                                                    int timeout_seconds,
                                                    bool clamp_interrupt_or_end);
  static bool is_compact_not_steerable(const json& error_obj);

  bool start_session(const SessionMeta& meta, std::string& err, proc::ExecOptions opts);
  json skill_commands(const SessionMeta& meta, const std::atomic<bool>* cancel);
  bool compact(const std::string& session_id, std::string& err);
  bool await_steerable_turn(const std::string& session_id);
  bool send_turn(const SessionMeta& turn,
                 const json& body,
                 const std::string& request_id,
                 bool steer,
                 std::string& err);
  bool revert_before_turn(const std::string& session_id, const std::string& before_turn_id, std::string& err);
  bool cancel_turn(const std::string& session_id);
  void stop_session(const std::string& session_id);
  void stop_all();

  bool running(const std::string& session_id) { return sessions_.running(session_id); }
  json info(const std::string& session_id) { return sessions_.info(session_id); }

 private:
  struct LiveCodex : AgentInteraction {
    using AgentInteraction::AgentInteraction;
    std::string thread_id;
    std::string turn_id;
    std::string model;
    std::mutex turn_mu;
    std::condition_variable turn_ready;
    int start_id = 0;
    int compact_id = 0;
    int interrupt_id = 0;
    std::atomic<int> catalog_id{0};
    CodexSkills skills;
    std::map<std::string, std::string> streamed_items;
    struct Output {
      std::string text;
      int64_t published = 0;
    };
    std::map<std::string, Output> command_output;
    std::string last_error;
  };

  void receive(const std::shared_ptr<LiveCodex>& live, const json& frame);
  SessionPool<LiveCodex> sessions_;
  std::string profile_dir_;
  JournalEngine& journal_;
  orchestration::WorkerDock& dock_;
};

}  // namespace sunshine::agents
