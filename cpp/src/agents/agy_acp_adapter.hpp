#pragma once

#include "agents/agent_interaction.hpp"
#include "agents/agy_notice.hpp"
#include "agents/agy_steering.hpp"
#include "common/json_canon.hpp"
#include "common/process.hpp"
#include "orchestration/worker_dock.hpp"

#include <map>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace sunshine::agents {

class AgyAcpAdapter {
 public:
  AgyAcpAdapter(std::string profile_dir, JournalEngine& journal, orchestration::WorkerDock& dock);
  ~AgyAcpAdapter();

  // Pure contract builders (directly unit-tested in cpp/tests/test_agent_adapters.cpp).
  static std::vector<std::string> build_launch_args(const std::string& gemini_dir,
                                                    const std::string& relative_app_data_slot,
                                                    const std::vector<std::string>& extra_args = {});
  static void prepare_slot_symlinks(const std::string& shared_gemini_dir,
                                    const std::string& slot_dir);
  static json build_initialize_params();
  static json build_session_request(bool is_resume,
                                    const std::string& cwd,
                                    const std::string& system_prompt_append,
                                    const json& resume_cursor,
                                    const std::string& model,
                                    const std::string& thought_level,
                                    std::string& out_method);
  static bool needs_auth_route_migration(const json& resume_cursor);
  static std::string escape_slash_commands_in_context(const std::string& text);
  static bool should_auto_approve(const std::string& mode, const std::string& tool_call_id);
  static json build_context_capabilities();
  static std::vector<std::string> poll_swarm_members(const std::string& brain_dir,
                                                     const std::string& conversation_id);

  bool start_session(const SessionMeta& meta,
                     const std::string& system_prompt,
                     std::string& err, proc::ExecOptions opts);
  bool send_prompt(const std::string& session_id, json attachments,
                   const std::string& request_id, const json& body, bool steer, json& submission, std::string& err);
  bool cancel_turn(const std::string& session_id);
  void stop_session(const std::string& session_id);
  void stop_all();

  bool running(const std::string& session_id) { return sessions_.running(session_id); }
  json info(const std::string& session_id) { return sessions_.info(session_id); }
  bool accepts_images(const std::string& session_id) {
    auto live = sessions_.get(session_id);
    return !live || live->accepts_images;
  }

 private:
  struct LiveAgy : AgentInteraction {
    using AgentInteraction::AgentInteraction;
    bool accepts_images = false;
    AgyNotices notices;
    std::string slot;
    std::string acp_session_id;
    std::map<std::string, std::string> tool_items;
    struct Steer {
      int rpc;
      std::string request;
      std::optional<json> answer;
    };
    std::mutex prompt_mu;
    int prompt_id = 0;
    AgyReadPoint point;
    std::vector<Steer> steers;
    std::optional<json> held;
    struct Message {
      std::string row;
      bool open = false;
    };
    std::map<std::string, Message> messages;
    std::vector<std::string> open_messages;
    void append_text(std::vector<AgyNotices::Part> parts);
    void flush_messages();
    std::string finish_output(bool cancelled);
    void advance();
    void answer(const json& frame);
  };

  void receive(const std::shared_ptr<LiveAgy>& live, const json& frame);
  SessionPool<LiveAgy> sessions_;
  std::string profile_dir_;
  JournalEngine& journal_;
  orchestration::WorkerDock& dock_;
};

}  // namespace sunshine::agents
