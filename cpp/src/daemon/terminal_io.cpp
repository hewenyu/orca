#include "daemon/rpc_terminal.hpp"

#include "agents/agent_hook_server.hpp"
#include "crypto/crypto.hpp"
#include "common/uuid.hpp"
#include "pty/terminal_selector.hpp"

namespace sunshine::daemon {
namespace {
json error(const std::string& code, const std::string& reason) {
  return {{"error", {{"code", code}, {"message", reason}}}};
}

json send_receipt(const std::string& handle, size_t bytes, std::string outcome,
                  std::string reason = {}, std::string refused = {}) {
  bool accepted = outcome == "accepted";
  json result = {{"handle", handle}, {"accepted", accepted}, {"bytesWritten", bytes},
                 {"writeSettlement", {{"outcome", outcome}}}};
  if (!reason.empty()) result["writeSettlement"]["reason"] = reason;
  if (!refused.empty()) result["refusedReason"] = refused;
  return {{"ok", accepted}, {"send", std::move(result)}};
}
}  // namespace

bool RpcTerminal::hibernate_terminal(const json& params, uint64_t conn_id) {
  auto settings = settings_.get_settings(false).at("settings");
  auto experiment = settings.value("desktopExperiments", json::object());
  if (!experiment.is_object() || !experiment.value("agentHibernation", false) ||
      !settings.value("agentStatusHooksEnabled", true)) return false;
  auto minutes = experiment.value("idleMinutes", 30);
  if (minutes < 1 || minutes > 1440) minutes = 30;
  const auto idle = int64_t{60000} * minutes;
  auto handle = params.value("ptyId", "");
  if (handle.empty()) return false;
  {
    std::lock_guard lock(mu_);
    for (auto& [_, mc] : mux_by_conn_) {
      if (mc.mobile && mc.handle_to_stream.contains(handle)) return false;
    }
  }
  for (const auto& row : hooks_.get_snapshot()) {
    if (row.value("source", "") != "osc7501" || row.value("terminalHandle", "") != handle ||
        row.value("agentType", "") != "codex" || row.value("state", "") != "done" ||
        row.value("paneKey", "") != params.value("paneKey", "") ||
        row.value("worktreeId", "") != params.value("worktreeId", "") ||
        row.value("receivedAt", int64_t{}) != params.value("receivedAt", int64_t{}) ||
        !row.contains("providerSession") || row.at("providerSession").value("id", "") != params.value("sessionId", "") ||
        row.contains("subagents") || row.at("programStatus").at("state") != "done" ||
        row.at("mainAgent").value("outcome", "") != "success" ||
        now_epoch_ms() - std::max(row.at("stateStartedAt").get<int64_t>(), row.at("turnEndedAt").get<int64_t>()) < idle) {
      continue;
    }
    auto cwd = catalog_.resolve_worktree_path("id:" + row.value("worktreeId", ""));
    if (!cwd || *cwd != row.at("providerSession").value("cwd", "")) return false;
    return layout_.hibernate_pane(row, conn_id, [&]() {
      json command = {{"ptyId", handle}, {"incarnationId", row.at("incarnationId")}, {"idleMs", idle},
                      {"sessionId", row.at("providerSession").at("id")}, {"worktreeId", row.at("worktreeId")},
                      {"paneKey", row.at("paneKey")}};
      auto result = pty_.request("hibernate", command, 5000);
      return result && result->value("ok", false) && result->at("result").value("stopped", false);
    });
  }
  return false;
}

json RpcTerminal::terminal_io(const std::string& method, const json& params) {
  auto handle = pty::terminal_selector(params);
  if (handle.empty()) return error("invalid_argument", "Missing or conflicting terminal handles");
  auto incarnation = params.value("expectedIncarnationId", "");
  json request = {{"ptyId", handle}, {"incarnationId", incarnation}};
  if (method == "terminal.read") {
    bool screen = params.value("screen", false);
    if (params.contains("cursor")) {
      auto& cursor = params.at("cursor");
      if (screen || !cursor.is_number_integer() || cursor < 0) {
        return error("invalid_argument", "Only stream reads accept a non-negative integer cursor");
      }
      request["cursor"] = cursor;
    }
    request["screen"] = screen;
    request["limit"] = params.value("limit", 0);
    auto reply = pty_.request("read", request, 5000);
    if (!reply) return error("pty_unavailable", "No response from the PTY host");
    if (!reply->value("ok", false)) return error(reply->value("error", "pty_unavailable"), "Cannot read terminal");
    auto& read = reply->at("result");
    std::string output;
    size_t i = 0;
    for (const auto& line : read.at("tail")) {
      if (i++) output.push_back('\n');
      output += line.get_ref<const std::string&>();
    }
    return {{"output", output}, {"tail", read.at("tail")}, {"seq", read.at("seq")}, {"terminal", read}};
  }

  std::string text = params.value("text", params.value("data", ""));
  bool interrupt = params.contains("interrupt") && params.at("interrupt") == true;
  bool enter = params.contains("enter") && params.at("enter") == true;
  if (!enter && !interrupt && text.empty()) return error("invalid_argument", "Missing terminal input");
  if (params.contains("requireStartupDialog")) {
    return send_receipt(handle, 0, "refused", "provider_refused_write", "approval-unseen");
  }
  bool agent_prompt = !interrupt && enter && !text.empty() &&
                      params.value("inputKind", "") != "query-reply";
  bool found = false;
  if (agent_prompt || params.contains("requireAgentStatus")) {
    for (const auto& row : hooks_.get_snapshot()) {
      if (row.value("terminalHandle", "") != handle || !row.contains("agentType")) continue;
      if (!incarnation.empty() && row.value("incarnationId", "") != incarnation) continue;
      if (params.contains("requireAgentStatus") &&
          (row.at("state") == "waiting" || row.at("state") == "blocked")) {
        return send_receipt(handle, 0, "refused", "provider_refused_write", "permission");
      }
      request["incarnationId"] = row.value("incarnationId", incarnation);
      found = true;
      break;
    }
    if (params.contains("requireAgentStatus") && !found) {
      return send_receipt(handle, 0, "refused", "provider_refused_write", "no-agent");
    }
  }
  if (interrupt) text.insert(text.begin(), '\x03');
  request["agentPrompt"] = method == "terminal.paste" || (agent_prompt && (found || params.value("agentPrompt", false)));
  request["dataB64"] = crypto::base64_encode(std::span<const uint8_t>(
      reinterpret_cast<const uint8_t*>(text.data()), text.size()));
  request["enter"] = enter;
  auto reply = pty_.request("write", request, 8000);
  if (!reply) return send_receipt(handle, 0, "unverifiable", "transport_settlement_lost");
  if (!reply->value("ok", false)) return send_receipt(handle, 0, "refused", "transport_rejected_before_handoff");
  const auto& written = reply->at("result");
  auto sent = written.value("bytesWritten", size_t{});
  if (!written.value("written", false) || !written.contains("bytesWritten")) {
    return sent ? send_receipt(handle, sent, "unverifiable", "partial_write")
                : send_receipt(handle, 0, "unverifiable", "transport_settlement_lost");
  }
  return send_receipt(handle, sent, "accepted");
}
}  // namespace sunshine::daemon
