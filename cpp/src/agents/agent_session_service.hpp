#pragma once

#include "agents/agent_hook_server.hpp"
#include "agents/agy_acp_adapter.hpp"
#include "agents/attachment_store.hpp"
#include "agents/claude_stream_adapter.hpp"
#include "agents/codex_appserver_adapter.hpp"
#include "agents/journal_engine.hpp"
#include "common/json_canon.hpp"
#include "orchestration/worker_dock.hpp"

#include <string>

namespace sunshine::agents {

class AgentSessionService {
 public:
  AgentSessionService(std::string profile_dir,
                      JournalEngine& journal,
                      AttachmentStore& attachments,
                      AgentHookServer& hooks,
                      orchestration::WorkerDock& dock);

  json dispatch_rpc(const std::string& method, const json& params, bool& handled);
  bool deliver_chat_mail(const std::string& session_id, const json& mail_notice);
  void stop_all();

 private:
  json installed_agents();
  json create_session(const json& params);
  json send_message(const json& params);
  json model_catalog(const json& params);
  json list_agents();
  json show_agent(const json& params);

  std::string profile_dir_;
  JournalEngine& journal_;
  AttachmentStore& attachments_;
  AgentHookServer& hooks_;
  orchestration::WorkerDock& dock_;
  AgyAcpAdapter agy_;
  CodexAppServerAdapter codex_;
  ClaudeStreamAdapter claude_;
};

}  // namespace sunshine::agents
