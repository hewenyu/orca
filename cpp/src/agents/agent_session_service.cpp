#include "agents/agent_session_service.hpp"

#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"

namespace sunshine::agents {
namespace {

std::string normalize_provider(const std::string& raw) {
  if (raw == "agy" || raw == "antigravity") return "antigravity";
  if (raw == "codex") return "codex";
  if (raw == "claude" || raw == "claude-code") return "claude";
  return raw;
}

json session_to_json(const SessionMeta& m) {
  return json{
      {"sessionId", m.session_id},
      {"agent", m.provider},
      {"provider", m.provider},
      {"worktreeId", m.worktree_id},
      {"cwd", m.cwd},
      {"title", m.title},
      {"state", m.state},
      {"mode", m.mode},
      {"model", m.model},
      {"effort", m.effort},
      {"epoch", m.epoch},
      {"liveTextShown", m.live_text_shown},
      {"updatedAt", m.updated_at},
  };
}

}  // namespace

AgentSessionService::AgentSessionService(std::string profile_dir,
                                         JournalEngine& journal,
                                         AttachmentStore& attachments,
                                         AgentHookServer& hooks,
                                         orchestration::WorkerDock& dock)
    : profile_dir_(std::move(profile_dir)),
      journal_(journal),
      attachments_(attachments),
      hooks_(hooks),
      dock_(dock),
      agy_(profile_dir_, journal_, dock_),
      codex_(profile_dir_, journal_, dock_),
      claude_(profile_dir_, journal_, dock_) {}

void AgentSessionService::stop_all() {
  agy_.stop_all();
  codex_.stop_all();
  claude_.stop_all();
}

json AgentSessionService::installed_agents() {
  std::vector<std::string> extra{"/opt/homebrew/bin", "/usr/local/bin"};
  auto check = [&](const char* id, const char* bin, const char* label, bool is_default) {
    std::string p = proc::find_executable_in_path(bin, extra);
    return json{
        {"id", id},
        {"label", label},
        {"installed", !p.empty()},
        {"executable", p},
        {"default", is_default},
        {"supportsChat", true},
    };
  };
  return json{
      {"agents",
       json::array({
           check("antigravity", "agy", "Antigravity", false),
           check("claude", "claude", "Claude Code", true),
           check("codex", "codex", "Codex", false),
       })},
  };
}

json AgentSessionService::model_catalog(const json&) {
  return json{
      {"providers",
       {
           {"antigravity", json::array({json{{"id", "gemini-2.5-pro"}, {"label", "Gemini 2.5 Pro"}}})},
           {"claude", json::array({json{{"id", "claude-sonnet-4"}, {"label", "Claude Sonnet 4"}}})},
           {"codex", json::array({json{{"id", "gpt-5.4"}, {"label", "GPT-5.4"}}})},
       }},
  };
}

json AgentSessionService::create_session(const json& params) {
  std::string client_op_id = params.value("clientOperationId", "");
  std::string fp = JournalEngine::compute_envelope_fingerprint("agentSession.create", params);
  if (auto cached = journal_.lookup_envelope(client_op_id, fp)) return *cached;

  std::string provider = normalize_provider(params.value("agent", params.value("provider", "claude")));
  if (provider != "antigravity" && provider != "codex" && provider != "claude") {
    return json{{"error", {{"code", "unsupported_agent"}, {"message", "Only antigravity, codex, and claude are supported"}}}};
  }
  SessionMeta meta;
  meta.session_id = params.value("sessionId", "sess_" + generate_uuid_v4().substr(0, 12));
  meta.provider = provider;
  meta.worktree_id = params.value("worktreeId", params.value("worktree", ""));
  meta.cwd = params.value("cwd", fs::home_dir());
  meta.title = params.value("title", provider + " chat");
  meta.mode = params.value("mode", "ask");
  meta.model = params.value("model", "");
  meta.effort = params.value("effort", "");
  meta.state = "idle";
  meta.created_at = now_epoch_ms();
  meta.updated_at = meta.created_at;
  journal_.upsert_session(meta);

  std::string start_err;
  bool started = false;
  if (provider == "antigravity") started = agy_.start_session(meta, params.value("systemPrompt", ""), start_err);
  else if (provider == "codex") started = codex_.start_session(meta, start_err);
  else started = claude_.start_session(meta, start_err);

  if (params.contains("prompt") && params["prompt"].is_string() && !params["prompt"].get<std::string>().empty()) {
    std::string p = params["prompt"].get<std::string>();
    journal_.append_item(meta.session_id, "u_" + generate_uuid_v4().substr(0, 8), json{
        {"role", "user"},
        {"blocks", json::array({json{{"type", "text"}, {"text", p}}})},
    });
    if (started) {
      std::string send_err;
      if (provider == "antigravity") agy_.send_prompt(meta.session_id, p, json::array(), send_err);
      else if (provider == "codex") codex_.send_turn(meta.session_id, p, false, send_err);
      else claude_.send_prompt(meta.session_id, {p}, json::array(), "next", send_err);
    }
  }

  json res{
      {"ok", true},
      {"session", session_to_json(meta)},
      {"sessionId", meta.session_id},
      {"started", started},
      {"startError", start_err.empty() ? json(nullptr) : json(start_err)},
  };
  journal_.save_envelope(client_op_id, fp, res);
  return res;
}

json AgentSessionService::send_message(const json& params) {
  std::string client_op_id = params.value("clientOperationId", params.value("retryRequestId", ""));
  std::string fp = JournalEngine::compute_envelope_fingerprint("agentSession.send", params);
  if (auto cached = journal_.lookup_envelope(client_op_id, fp)) return *cached;

  std::string sid = params.value("sessionId", "");
  auto meta = journal_.get_session(sid);
  if (!meta) return json{{"error", {{"code", "not_found"}, {"message", "Agent session not found"}}}};
  std::string text = params.value("text", params.value("body", ""));
  std::string priority = params.value("priority", "next");

  if (meta->provider == "claude" && ClaudeStreamAdapter::is_blocked_slash_command(text)) {
    return json{{"error", {{"code", "blocked_command"}, {"message", "Cannot send /clear, /reset, or /new"}}}};
  }

  std::string item_id = "u_" + generate_uuid_v4().substr(0, 8);
  journal_.append_item(sid, item_id, json{
      {"role", "user"},
      {"blocks", json::array({json{{"type", "text"}, {"text", text}}})},
  });

  std::string send_err;
  bool ok = false;
  if (meta->provider == "antigravity") ok = agy_.send_prompt(sid, text, json::array(), send_err);
  else if (meta->provider == "codex") ok = codex_.send_turn(sid, text, priority == "now", send_err);
  else ok = claude_.send_prompt(sid, {text}, json::array(), priority, send_err);

  json res{
      {"ok", true},
      {"accepted", true},
      {"dispatchedLive", ok},
      {"sessionId", sid},
      {"requestId", item_id},
      {"dispatchError", send_err.empty() ? json(nullptr) : json(send_err)},
  };
  journal_.save_envelope(client_op_id, fp, res);
  return res;
}

bool AgentSessionService::deliver_chat_mail(const std::string& session_id, const json& mail_notice) {
  auto meta = journal_.get_session(session_id);
  if (!meta) return false;
  std::string body_txt = mail_notice.value("body", "");
  journal_.append_item(session_id, "mail_" + generate_uuid_v4().substr(0, 8), json{
      {"role", "user"},
      {"from", mail_notice.value("from", json::object())},
      {"subject", mail_notice.value("subject", "")},
      {"blocks", json::array({json{{"type", "text"}, {"text", body_txt}}})},
  });
  std::string err;
  if (meta->provider == "antigravity") agy_.send_prompt(session_id, body_txt, json::array(), err);
  else if (meta->provider == "codex") codex_.send_turn(session_id, body_txt, false, err);
  else claude_.send_prompt(session_id, {body_txt}, json::array(), "next", err);
  return true;
}

json AgentSessionService::list_agents() {
  json arr = json::array();
  for (const auto& s : journal_.list_sessions()) {
    arr.push_back(json{
        {"orcaSessionId", s.session_id},
        {"sessionId", s.session_id},
        {"kind", "chat"},
        {"agent", s.provider},
        {"state", s.state},
        {"title", s.title},
        {"worktreeId", s.worktree_id},
        {"cwd", s.cwd},
    });
  }
  return json{{"agents", arr}};
}

json AgentSessionService::show_agent(const json& params) {
  std::string sid = params.value("sessionId", "");
  auto s = journal_.get_session(sid);
  if (!s) return json{{"error", {{"code", "not_found"}, {"message", "Agent not found"}}}};
  return json{{"agent", session_to_json(*s)}};
}

json AgentSessionService::dispatch_rpc(const std::string& method, const json& params, bool& handled) {
  handled = true;

  // Attachments.
  if (method == "agentSessionAttachment.uploadStart") return attachments_.upload_start(params);
  if (method == "agentSessionAttachment.uploadAppend") return attachments_.upload_append(params);
  if (method == "agentSessionAttachment.uploadCommit") return attachments_.upload_commit(params);
  if (method == "agentSessionAttachment.uploadAbort") return attachments_.upload_abort(params);
  if (method == "agentSessionAttachment.read") return attachments_.read(params);
  if (method == "agentSessionAttachment.readTextChunk") return attachments_.read_text_chunk(params);

  // Agent status.
  if (method == "agentStatus.getAuthority") {
    if (params.contains("paneKey") && params["paneKey"].is_string()) {
      std::string pk = params["paneKey"].get<std::string>();
      auto snap = hooks_.get_snapshot();
      for (const auto& row : snap) {
        if (row.is_object() && row.value("sessionId", "") == pk) return row;
      }
      return json(nullptr);
    }
    return hooks_.get_authority();
  }
  if (method == "agentStatus.getSnapshot") return hooks_.get_snapshot();
  if (method == "agentStatus.hibernate") return hooks_.hibernate(params);

  // Agent top-level CLI helpers.
  if (method == "preflight.detectAgents") {
    std::vector<std::string> extra{"/opt/homebrew/bin", "/usr/local/bin"};
    json found = json::array();
    if (!proc::find_executable_in_path("claude", extra).empty()) found.push_back("claude");
    if (!proc::find_executable_in_path("codex", extra).empty()) found.push_back("codex");
    if (!proc::find_executable_in_path("agy", extra).empty()) found.push_back("antigravity");
    return json{{"agents", found}};
  }
  if (method == "agent.installed" || method == "agentSession.agents") return installed_agents();
  if (method == "agent.list") return list_agents();
  if (method == "agent.show") return show_agent(params);
  if (method == "agent.read") return journal_.history(params);
  if (method == "agent.launch" || method == "agent.launchReplay") return create_session(params);
  if (method == "agent.send") return send_message(params);
  if (method == "agent.wait") {
    return json{{"state", "done"}, {"outcome", "success"}, {"requestId", params.value("requestId", "")}};
  }

  // agentSession.*
  if (method == "agentSession.create" || method == "agentSession.ensure") return create_session(params);
  if (method == "agentSession.send" || method == "agentSession.sendRecorded") return send_message(params);
  if (method == "agentSession.history") return journal_.history(params);
  if (method == "agentSession.item") return journal_.get_item(params.value("sessionId", ""), params.value("itemId", ""));
  if (method == "agentSession.currentRequests") return journal_.current_requests(params.value("sessionId", ""));
  if (method == "agentSession.modelCatalog") return model_catalog(params);
  if (method == "agentSession.commands") return json{{"commands", json::array()}};
  if (method == "agentSession.options") {
    auto s = journal_.get_session(params.value("sessionId", ""));
    if (!s) return json{{"options", json::object()}};
    return json{{"options", {{"mode", s->mode}, {"model", s->model}, {"effort", s->effort}}}};
  }
  if (method == "agentSession.setOption") {
    auto s = journal_.get_session(params.value("sessionId", ""));
    if (!s) return json{{"error", {{"code", "not_found"}, {"message", "Session not found"}}}};
    std::string key = params.value("key", "");
    std::string val = params.value("value", "");
    if (key == "mode") s->mode = val;
    else if (key == "model") s->model = val;
    else if (key == "effort") s->effort = val;
    journal_.upsert_session(*s);
    return json{{"ok", true}, {"options", {{"mode", s->mode}, {"model", s->model}, {"effort", s->effort}}}};
  }
  if (method == "agentSession.liveTextShown") {
    journal_.set_live_text_shown(params.value("sessionId", ""), params.value("shown", true));
    return json{{"ok", true}};
  }
  if (method == "agentSession.cancel") {
    std::string sid = params.value("sessionId", "");
    auto s = journal_.get_session(sid);
    if (s) {
      if (s->provider == "antigravity") agy_.cancel_turn(sid);
      else if (s->provider == "codex") codex_.cancel_turn(sid);
      else claude_.cancel_turn(sid);
    }
    journal_.update_session_state(sid, "idle");
    return json{{"ok", true}};
  }
  if (method == "agentSession.delete") {
    std::string sid = params.value("sessionId", "");
    agy_.stop_session(sid);
    codex_.stop_session(sid);
    claude_.stop_session(sid);
    journal_.delete_session(sid);
    return json{{"ok", true}};
  }
  if (method == "agentSession.respondToApproval" || method == "agentSession.respondToQuestion") {
    std::string cid = params.value("clientOperationId", "");
    std::string fp = JournalEngine::compute_envelope_fingerprint(method, params);
    if (auto cached = journal_.lookup_envelope(cid, fp)) return *cached;
    json res;
    std::string sid = params.value("sessionId", "");
    auto s = journal_.get_session(sid);
    if (method == "agentSession.respondToQuestion" && s && s->provider == "codex") {
      std::string req_id = params.value("requestId", params.value("approvalId", ""));
      bool ok = false;
      if (params.contains("answers") && params["answers"].is_object()) {
        for (const auto& [qid, aval] : params["answers"].items()) {
          std::string a = aval.is_string() ? aval.get<std::string>() : aval.dump();
          ok = codex_.respond_user_input(sid, req_id, qid, a) || ok;
        }
      } else {
        std::string qid = params.value("questionId", "");
        std::string a = params.value("answer", params.value("selectedOptionId", ""));
        ok = codex_.respond_user_input(sid, req_id, qid, a);
      }
      res = ok ? json{{"ok", true}, {"requestId", req_id}}
               : json{{"ok", false}, {"error", {{"code", "not_found"}, {"message", "Pending question not found"}}}};
    } else {
      res = dock_.answer_approval(params);
    }
    journal_.save_envelope(cid, fp, res);
    return res;
  }
  if (method == "agentSession.rewind") {
    std::string sid = params.value("sessionId", "");
    std::string turn_id = params.value("beforeTurnId", params.value("turnId", ""));
    auto s = journal_.get_session(sid);
    if (s && s->provider == "codex") codex_.revert_before_turn(sid, turn_id);
    return journal_.rewind_session(sid, turn_id);
  }
  if (method == "agentSession.rewindCheckpoint") {
    return journal_.rewind_checkpoint(params.value("sessionId", ""), params.value("turnId", ""));
  }
  if (method == "agentSession.reveal" || method == "agentSession.backgroundCommand" ||
      method == "agentSession.conversationCommand") {
    return json{{"ok", true}};
  }
  if (method == "agentSession.queuedMessageDelete") {
    return journal_.delete_queued_message(params.value("sessionId", ""), params.value("id", ""));
  }
  if (method == "agentSession.queuedMessageEditHold") {
    return journal_.hold_queued_message(params.value("sessionId", ""), params.value("id", ""), params.value("leaseMs", int64_t{10000}));
  }
  if (method == "agentSession.queuedMessageMove") {
    return journal_.move_queued_message(params.value("sessionId", ""), params.value("id", ""), params.value("toIndex", 0));
  }
  if (method == "agentSession.queuedMessageUpdate") {
    return journal_.update_queued_message(params.value("sessionId", ""), params.value("id", ""), params.value("patch", json::object()));
  }
  if (method == "agentSession.queuedMessageSend") {
    auto msg = journal_.pop_next_queued_message(params.value("sessionId", ""));
    if (!msg) return json{{"ok", false}};
    return send_message(json{{"sessionId", params.value("sessionId", "")}, {"text", msg->value("text", "")}});
  }
  if (method == "agentSession.queuedMessagesResume") {
    return json{{"ok", true}, {"queued", journal_.list_queued_messages(params.value("sessionId", ""))}};
  }
  if (method == "agentSession.toolCaller") {
    std::string sid = params.value("sessionId", "");
    auto s = journal_.get_session(sid);
    if (!s) return json{{"error", {{"code", "session_tool_caller_ended"}, {"message", "Session not found or ended"}}}};
    return json{{"ok", true}, {"sessionId", sid}, {"provider", s->provider}};
  }

  handled = false;
  return json{};
}

}  // namespace sunshine::agents
