#include "agents/agent_hook_server.hpp"
#include "agents/agent_interaction.hpp"
#include "agents/agy_acp_adapter.hpp"
#include "agents/attachment_store.hpp"
#include "agents/claude_stream_adapter.hpp"
#include "agents/codex_appserver_adapter.hpp"
#include "agents/journal_engine.hpp"
#include "common/fs_atomic.hpp"
#include "orchestration/orchestration_db.hpp"
#include "orchestration/worker_dock.hpp"

#include <unistd.h>

#include <filesystem>
#include <string>
#include <vector>

extern void report_failure(const char* file, int line, const std::string& expr);
#define CHECK(cond) do { if (!(cond)) report_failure(__FILE__, __LINE__, #cond); } while (0)

void run_agent_adapter_tests() {
  using namespace sunshine;
  using namespace sunshine::agents;
  namespace fs_std = std::filesystem;

  std::string tmp = "/tmp/sunshine-cpp-test-agents-" + std::to_string(::getpid());
  fs_std::remove_all(tmp);
  fs::ensure_dir(tmp, 0700);

  // AttachmentStore: 0-byte upload MUST fail commit without >= 1 uploadAppend at offset 0.
  AttachmentStore att(tmp);
  auto st = att.upload_start(json{{"sessionId", "s1"}, {"fileName", "empty.txt"}, {"mimeType", "text/plain"}, {"size", 0}});
  std::string uid = st["uploadId"];
  auto bad_commit = att.upload_commit(json{{"uploadId", uid}});
  CHECK(bad_commit.contains("error") && bad_commit["error"]["code"] == "upload_empty_append_required");
  auto app = att.upload_append(json{{"uploadId", uid}, {"offset", 0}, {"data", ""}});
  CHECK(app.value("ok", false));
  auto good_commit = att.upload_commit(json{{"uploadId", uid}});
  CHECK(!good_commit.contains("error") && good_commit["size"] == 0);

  {
    JournalEngine journal(tmp);
    CHECK(journal.open());
    SessionMeta legacy;
    legacy.session_id = "v4";
    legacy.provider = "claude";
    CHECK(journal.upsert_session(legacy));
    journal.append_item("v4", "old-turn", {{"kind", "turn"}, {"state", "completed"}, {"outcome", "failed"}});
    journal.append_item("v4", "old-request", {{"kind", "approval"}, {"requestId", "r1"},
                                               {"toolName", "ExitPlanMode"}, {"resolution", {{"state", "pending"}}}});
    auto history = journal.history({{"sessionId", "v4"}});
    auto turn = journal.latest_turn("v4").at("turn");
    CHECK(turn.at("turnId") == "old-turn");
    CHECK(turn.at("outcome") == "failure");
    CHECK(history.at("page").at("items").at(0).at("body") == turn);
    CHECK(journal.get_item("v4", "old-request").at("body").at("kind") == "status");
    CHECK(journal.current_requests("v4").at("requests").empty());
  }

  // JournalEngine: envelope fingerprints & DeltaAppendCache caps.
  std::string fp_a = JournalEngine::compute_envelope_fingerprint("agentSession.send", json{{"text", "hi   "}, {"from", "x"}, {"origin", "y"}});
  std::string fp_b = JournalEngine::compute_envelope_fingerprint("agentSession.send", json{{"text", "hi"}});
  CHECK(fp_a == fp_b);
  std::string fp_c1 = JournalEngine::compute_envelope_fingerprint("agentSession.create", json{{"tabId", "t1"}, {"tabPlacement", "right"}});
  std::string fp_c2 = JournalEngine::compute_envelope_fingerprint("agentSession.create", json{{"tabId", "t1"}, {"expectedRuntimeFence", nullptr}});
  CHECK(fp_c1 == fp_c2);
  DeltaAppendCache d8(false), d16(true);
  CHECK(d8.capacity() == 8 && d16.capacity() == 16);

  // Antigravity ACP invariants (#7-#12).
  auto agy_args = AgyAcpAdapter::build_launch_args("/home/u/.gemini", "/abs/slot");
  CHECK(agy_args[0] == "acp");
  CHECK(agy_args[3] == "--app-data-dir" && !agy_args[4].empty() && agy_args[4][0] != '/');
  auto agy_init = AgyAcpAdapter::build_initialize_params();
  CHECK(agy_init["clientCapabilities"]["fs"]["readTextFile"] == false);
  CHECK(agy_init["clientCapabilities"]["terminal"] == false);
  std::string m1, m2;
  auto new_req = AgyAcpAdapter::build_session_request(true, "/w", "SYS", json{{"sessionId", "old"}, {"auth", "legacy"}}, "gem", "high", m1);
  CHECK(m1 == "session/new" && new_req["_meta"]["antigravity"]["systemPrompt"]["append"] == "SYS");
  auto res_req = AgyAcpAdapter::build_session_request(true, "/w", "SYS", json{{"sessionId", "cur"}, {"auth", "agy-login"}}, "gem", "high", m2);
  CHECK(m2 == "session/resume" && !res_req.contains("_meta"));
  CHECK(!AgyAcpAdapter::should_auto_approve("full-access", "interaction_42"));
  CHECK(AgyAcpAdapter::should_auto_approve("full-access", "call_42"));
  CHECK(AgyAcpAdapter::escape_slash_commands_in_context("try /clear now").find("/\xE2\x80\x8B" "clear") != std::string::npos);

  orchestration::OrchestrationDb odb(tmp);
  odb.open();
  orchestration::WorkerDock dock(odb);
  // The first notification from either surface must be actionable, even synchronously.
  {
    JournalEngine journal(tmp);
    CHECK(journal.open());
    SessionMeta meta;
    meta.session_id = "immediate";
    meta.provider = "claude";
    CHECK(journal.upsert_session(meta));
    const auto& sid = meta.session_id;
    journal.begin_turn(sid, "start", {{"kind", "message"}, {"role", "user"}, {"text", "go"}});
    AgentInteraction live(meta, journal, dock);
    int deliveries = 0;
    std::vector<std::string> statuses;
    auto status_sub = journal.subscribe_status([&](const json& event) {
      if (event.value("sessionId", "") == sid) statuses.push_back(event.at("state"));
    });
    for (std::string id : {"worker", "chat", "later"}) {
      statuses.clear();
      json answer{{"sessionId", sid}, {"approvalId", id}, {"selectedOptionId", "deny"}};
      auto respond = [&] {
        CHECK(journal.get_session(sid)->state == "waiting_input");
        auto requests = journal.current_requests(sid).at("requests");
        CHECK(requests.size() == 1 && requests.at(0).at("itemId") == id);
        CHECK(dock.answer_approval(answer).value("ok", false));
      };
      auto worker = dock.subscribe_approvals([&](const json& event) {
        if (id == "worker" && !event.at("approvals").empty()) respond();
      });
      auto chat = journal.subscribe(sid, [&](const json& frame) {
        if (id == "chat" && !frame.at("actionablePromptIds").empty()) respond();
      });
      int before = deliveries;
      live.ask(id, {{"kind", "approval"}, {"toolName", "Read"}}, json::object(), [&](const json& reply) {
        ++deliveries;
        return reply.at("selectedOptionId") == "deny";
      });
      if (id == "later") {
        CHECK(statuses.size() == 1 && statuses.front() == "waiting_input");
        respond();
      }
      CHECK(!statuses.empty() && statuses.back() == "working");
      CHECK(journal.get_session(sid)->state == "working");
      CHECK(journal.current_requests(sid).at("requests").empty());
      CHECK(dock.list_approvals().at("approvals").empty());
      CHECK(!dock.answer_approval(answer).value("ok", false));
      CHECK(deliveries == before + 1);
      journal.unsubscribe(chat);
      dock.unsubscribe_approvals(worker);
    }
    journal.unsubscribe_status(status_sub);

    // An old unanswered request remains actionable beyond the visible tail.
    auto accept = [](const json&) { return true; };
    live.ask("early", {{"kind", "approval"}, {"toolName", "Read"}}, json::object(), accept);
    for (int i = 0; i < 220; ++i) {
      auto id = "progress-" + std::to_string(i);
      journal.append_item(sid, id, {{"kind", "status"}, {"text", id}});
    }
    live.ask("late", {{"kind", "question"}, {"title", "Choose"}}, json::object(), accept);
    auto page = journal.history({{"sessionId", sid}, {"limit", 1}}).at("page");
    CHECK(page.at("items").size() == 1);
    CHECK(page.at("actionablePromptIds") == json::array({"early", "late"}));
    CHECK(dock.answer_approval({{"sessionId", sid}, {"approvalId", "late"}, {"cancelled", true}}).at("ok"));
    CHECK(journal.get_session(sid)->state == "waiting_input");
    auto pending = journal.current_requests(sid).at("requests");
    CHECK(pending.size() == 1 && pending.at(0).at("itemId") == "early");
    CHECK(dock.answer_approval({{"sessionId", sid}, {"approvalId", "early"}, {"selectedOptionId", "deny"}}).at("ok"));
    CHECK(journal.current_requests(sid).at("requests").empty());
    CHECK(journal.get_session(sid)->state == "working");
    CHECK(journal.get_item(sid, "early").at("revision") == 2);
    CHECK(journal.get_item(sid, "late").at("body").at("resolution").at("state") == "cancelled");
    CHECK(!journal.get_item(sid, "unknown").contains("body"));
    live.finish("success");
  }

  // Agy TUI hooks (#13 & #14).
  AgentHookServer hooks(tmp, dock);
  int status = 0;
  std::string ct;
  std::map<std::string, std::string> hdrs{{"x-orca-agent-hook-token", hooks.token()}};
  std::string pre = hooks.handle_hook_event("/hook/antigravity", R"({"hook_event_name":"PreToolUse","conversation_id":"c1","tool_name":"swarm_wait"})", hdrs, status, ct);
  CHECK(status == 200 && pre.empty());
  std::string stop = hooks.handle_hook_event("/hook/antigravity", R"({"hook_event_name":"Stop","conversation_id":"c1","fullyIdle":true})", hdrs, status, ct);
  CHECK(stop == R"({"decision":""})");
  // swarm_wait latch keeps state working even when fullyIdle=true.
  CHECK(hooks.get_snapshot()[0]["state"] == "working");

  // Codex app-server invariants (#16-#23).
  auto cx_args = CodexAppServerAdapter::build_launch_args({"h1"}, {"--foo"});
  CHECK(cx_args[0] == "-c" && cx_args[1].starts_with("hooks.state={\"h1\"={enabled=false}}"));
  auto cx_init = CodexAppServerAdapter::build_initialize_params();
  CHECK(cx_init["extensions"].contains("openai/standard-form-input"));
  CHECK(CodexAppServerAdapter::build_thread_policy("ask")["sandbox"] == "read-only");
  CHECK(!CodexAppServerAdapter::build_thread_policy("full-access").contains("approvalsReviewer"));
  CHECK(CodexAppServerAdapter::build_revert_request(7, "t1", "b1")["method"] == "thread/revert");
  std::vector<std::string> disables;
  std::string mcp_err;
  CHECK(!CodexAppServerAdapter::can_disable_mcp_for_readonly(json{{"mcp_servers", {{"s", {{"enabled", true}, {"mdmLocked", true}}}}}}, disables, mcp_err));
  CHECK(CodexAppServerAdapter::is_compact_not_steerable(json{{"code", "activeTurnNotSteerable"}, {"data", {{"turnKind", "compact"}}}}));
  std::string toml = CodexAppServerAdapter::patch_config_toml_trusted_hash("# keep me\n", "myhook", "deadbeef", 99, true);
  CHECK(toml.find("# keep me") != std::string::npos && toml.find("timeout = 3") != std::string::npos);

  // Claude stream-json invariants (#24-#30).
  auto cl_args_new = ClaudeStreamAdapter::build_launch_args("u1", false, "2.1.326");
  CHECK(std::find(cl_args_new.begin(), cl_args_new.end(), "--await-initialize") != cl_args_new.end());
  CHECK(std::find(cl_args_new.begin(), cl_args_new.end(), "--session-id") != cl_args_new.end());
  auto cl_args_res = ClaudeStreamAdapter::build_launch_args("u1", true, "2.1.200");
  CHECK(std::find(cl_args_res.begin(), cl_args_res.end(), "--await-initialize") == cl_args_res.end());
  CHECK(std::find(cl_args_res.begin(), cl_args_res.end(), "--resume") != cl_args_res.end());
  auto cl_blocks = ClaudeStreamAdapter::build_user_message_content({"first", "second"}, json::array({json{{"type", "image"}}}));
  CHECK(cl_blocks.size() == 2 && cl_blocks[0]["type"] == "image" && cl_blocks[1]["type"] == "text");
  CHECK(cl_blocks[1]["text"] == "first\nsecond");
  CHECK(ClaudeStreamAdapter::build_user_message_content({""}, json::array({cl_blocks[0]})).size() == 1);
  CHECK(!ClaudeStreamAdapter::should_auto_approve("full-access", "AskUserQuestion", false));
  CHECK(!ClaudeStreamAdapter::should_auto_approve("full-access", "ExitPlanMode", false));
  CHECK(!ClaudeStreamAdapter::should_auto_approve("full-access", "Bash", true));
  CHECK(ClaudeStreamAdapter::format_ask_user_answer("Opt", "Desc") == "Opt \xE2\x80\x94 Desc");
  CHECK(ClaudeStreamAdapter::build_context_usage_request("r1")["request"]["detail"] == "summary");
  CHECK(ClaudeStreamAdapter::resolve_steer_priority("now", true) == "next");
  CHECK(ClaudeStreamAdapter::is_blocked_slash_command("/clear"));
  CHECK(ClaudeStreamAdapter::follow_logical_parent(
            {json{{"uuid", "b"}, {"subtype", "compact_boundary"}, {"logicalParentUuid", "a"}},
             json{{"uuid", "a"}}}, "b") == "a");

  fs_std::remove_all(tmp);
}
