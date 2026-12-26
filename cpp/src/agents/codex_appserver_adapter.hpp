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

  bool start_session(const SessionMeta& meta, std::string& err);
  bool send_turn(const std::string& session_id,
                 const std::string& text,
                 bool steer,
                 std::string& err);
  bool revert_before_turn(const std::string& session_id, const std::string& before_turn_id);
  bool respond_user_input(const std::string& session_id,
                          const std::string& request_id,
                          const std::string& question_id,
                          const std::string& answer);
  bool cancel_turn(const std::string& session_id);
  void stop_session(const std::string& session_id);
  void stop_all();

 private:
  struct PendingUserInputBatch {
    json rpc_id;
    std::vector<std::string> expected_question_ids;
    std::map<std::string, std::string> answers;
  };

  struct LiveCodex {
    std::string session_id;
    std::string thread_id;
    std::string mode = "ask";
    proc::PipedChild child;
    std::mutex write_mu;
    std::atomic<bool> stop{false};
    std::thread reader;
    int next_rpc_id = 1;
    std::map<std::string, PendingUserInputBatch> pending_inputs;
    bool compacting = false;
  };

  bool send_rpc(LiveCodex& live, const json& msg);
  void read_loop(std::shared_ptr<LiveCodex> live);

  std::string profile_dir_;
  JournalEngine& journal_;
  orchestration::WorkerDock& dock_;
  std::mutex mu_;
  std::map<std::string, std::shared_ptr<LiveCodex>> live_;
};

}  // namespace sunshine::agents
