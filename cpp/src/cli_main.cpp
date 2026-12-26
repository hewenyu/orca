#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/json_canon.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"
#include "net/ndjson_unix.hpp"
#include "services/skills_service.hpp"

#include <fcntl.h>
#include <spawn.h>
#include <unistd.h>

#include <charconv>
#include <cstdlib>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

extern char** environ;

namespace {

using sunshine::json;

std::string desktop_launcher() {
  const auto cli = sunshine::proc::self_executable_path();
  if (cli.empty()) return {};
  auto dir = sunshine::fs::parent_dir(cli);
  if (sunshine::fs::base_name(dir) == "bin" &&
      sunshine::fs::base_name(sunshine::fs::parent_dir(dir)) == "v2") {
    dir = sunshine::fs::parent_dir(sunshine::fs::parent_dir(dir));
    if (sunshine::fs::base_name(dir) == "Resources" &&
        sunshine::fs::base_name(sunshine::fs::parent_dir(dir)) == "Contents") {
      dir = sunshine::fs::join_path(sunshine::fs::parent_dir(dir), "MacOS");
    }
  }
  auto launcher = sunshine::fs::join_path(dir, sunshine::brand::kProductName);
  if (!sunshine::fs::is_executable(launcher) ||
      sunshine::fs::file_identity(launcher, true) == sunshine::fs::file_identity(cli, true)) return {};
  if (!sunshine::fs::is_executable(sunshine::fs::join_path(dir, "sunshine-ui")) &&
      !sunshine::fs::is_executable(sunshine::fs::join_path(dir, "../lib/sunshine/sunshine-ui"))) return {};
  return launcher;
}

bool start_desktop(const std::string& path) {
  posix_spawn_file_actions_t actions;
  if (posix_spawn_file_actions_init(&actions) != 0) return false;
  posix_spawnattr_t attributes;
  if (posix_spawnattr_init(&attributes) != 0) {
    posix_spawn_file_actions_destroy(&actions);
    return false;
  }
  pid_t pid = 0;
  char* argv[] = {const_cast<char*>(path.c_str()), nullptr};
  const bool started =
      posix_spawn_file_actions_addopen(&actions, STDIN_FILENO, "/dev/null", O_RDONLY, 0) == 0 &&
      posix_spawn_file_actions_addopen(&actions, STDOUT_FILENO, "/dev/null", O_WRONLY, 0) == 0 &&
      posix_spawn_file_actions_adddup2(&actions, STDOUT_FILENO, STDERR_FILENO) == 0 &&
      posix_spawnattr_setpgroup(&attributes, 0) == 0 &&
      posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETPGROUP) == 0 &&
      posix_spawn(&pid, path.c_str(), &actions, &attributes, argv, environ) == 0;
  posix_spawnattr_destroy(&attributes);
  posix_spawn_file_actions_destroy(&actions);
  return started;
}

int emit_error(const std::string& code, const std::string& msg, bool json_mode, int exit_code = 1) {
  if (json_mode) {
    std::cout << json{{"ok", false}, {"error", {{"code", code}, {"message", msg}}}}.dump() << "\n";
  } else {
    std::cerr << code << ": " << msg << "\n";
  }
  return exit_code;
}

int emit_result(const json& res, bool json_mode) {
  if (res.contains("error") && res["error"].is_object()) {
    std::string code = res["error"].value("code", "error");
    std::string msg = res["error"].value("message", "Request failed");
    return emit_error(code, msg, json_mode, 1);
  }
  if (json_mode) {
    std::cout << json{{"ok", true}, {"result", res}}.dump() << "\n";
  } else if (res.is_string()) {
    std::cout << res.get<std::string>() << "\n";
  } else {
    std::cout << res.dump(2) << "\n";
  }
  return 0;
}

// Mirrors src/cli/arguments/phase1-stripped-cli-commands.ts verbatim.
bool is_stripped_command(const std::vector<std::string>& pos, std::string& msg) {
  if (pos.empty()) return false;
  const std::string& root = pos[0];
  const std::string sub = pos.size() > 1 ? pos[1] : "";

  static const std::set<std::string> kBotRoots = {
      "bot", "bots", "chat", "slack", "lark", "google", "gmail",
      "calendar", "contacts", "drive", "docs", "sheets", "webhooks",
  };
  static const std::set<std::string> kRemoteRoots = {
      "serve", "environment", "host", "ssh", "relay", "vm",
  };
  static const std::set<std::string> kRemoteProjectSubs = {
      "setup-create", "setup-update", "setup-delete",
  };
  static const std::set<std::string> kBrowserRoots = {
      "browser", "open-url", "snapshot", "screenshot", "click", "fill", "type",
      "select", "scroll", "goto", "back", "reload", "eval", "wait", "check",
      "uncheck", "focus", "clear", "select-all", "keypress", "pdf", "full-screenshot",
      "hover", "drag", "upload", "exec", "extension", "cookie", "viewport",
      "geolocation", "intercept", "capture", "console", "network", "dblclick",
      "forward", "scrollintoview", "get", "is", "inserttext", "find", "set",
      "clipboard", "dialog", "storage", "download", "highlight", "mouse",
  };

  if (root == "computer") {
    msg = "Computer Use is disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "automations" || root == "automation") {
    msg = "Automations are disabled in Sunshine Phase 1.";
    return true;
  }
  if (kBotRoots.count(root)) {
    msg = "Bots and external messaging connectors are disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "claude-teams" || root == "agent-teams-tmux" || root == "team" || root == "teams") {
    msg = "Claude Agent Teams are disabled in Sunshine Phase 1.";
    return true;
  }
  if (kRemoteRoots.count(root) || (root == "project" && kRemoteProjectSubs.count(sub))) {
    msg = "Remote hosts and cross-machine dispatch are disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "emulator") {
    msg = "Mobile Emulator is disabled in Sunshine Phase 1.";
    return true;
  }
  if (kBrowserRoots.count(root) || (root == "tab" && !sub.empty() && sub != "move")) {
    msg = "Embedded Browser is disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "account" || root == "accounts") {
    msg = "AI provider account management is disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "mcp") {
    // Exception: `sunshine mcp connect --id <id> --agent antigravity` runs inert stdio MCP responder.
    if (sub == "connect") return false;
    msg = "MCP server management is disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "auth" || root == "artifacts" || root == "share" ||
      (root == "skills" && sub == "share")) {
    msg = "Orca Cloud sign-in and sharing are disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "linear" || root == "jira" || root == "task" || root == "tasks") {
    msg = "External task integrations are disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "plugin" || root == "plugins") {
    msg = "Plugins are disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "speech" || root == "voice") {
    msg = "Voice dictation is disabled in Sunshine Phase 1.";
    return true;
  }
  if (root == "stats") {
    msg = "Stats page is disabled in Sunshine Phase 1.";
    return true;
  }
  return false;
}

// Inert stdio JSON-RPC 2.0 MCP server for Antigravity `--mcp-config` compatibility.
int run_inert_mcp_server() {
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.empty()) continue;
    json req = json::parse(line, nullptr, false);
    if (req.is_discarded() || !req.is_object()) continue;
    std::string method = req.value("method", "");
    bool has_id = req.contains("id") && !req["id"].is_null();
    if (!has_id) continue;
    json id = req["id"];
    json result = json::object();
    if (method == "initialize") {
      result = json{
          {"protocolVersion", req.value("params", json::object()).value("protocolVersion", "2024-11-05")},
          {"capabilities", {{"tools", json::object()}}},
          {"serverInfo", {{"name", "sunshine-mcp"}, {"version", "1.0.0"}}},
      };
    } else if (method == "tools/list") {
      result = json{{"tools", json::array()}};
    } else if (method == "ping") {
      result = json::object();
    } else if (method == "resources/list") {
      result = json{{"resources", json::array()}};
    } else if (method == "prompts/list") {
      result = json{{"prompts", json::array()}};
    } else {
      std::cout << json{{"jsonrpc", "2.0"}, {"id", id},
                        {"error", {{"code", -32601}, {"message", "Method not found"}}}}.dump()
                << "\n" << std::flush;
      continue;
    }
    std::cout << json{{"jsonrpc", "2.0"}, {"id", id}, {"result", result}}.dump() << "\n" << std::flush;
  }
  return 0;
}

std::string resolve_socket_path(const std::string& profile_dir) {
  std::string primary = sunshine::fs::join_path(profile_dir, std::string(sunshine::brand::kRuntimeSocketFile));
  if (sunshine::fs::path_exists(primary)) return primary;
  std::string legacy = sunshine::fs::join_path(profile_dir, std::string(sunshine::brand::kLegacyRuntimeSocketFile));
  if (sunshine::fs::path_exists(legacy)) return legacy;
  return primary;
}

std::string read_runtime_auth_token(const std::string& profile_dir) {
  for (auto name : {sunshine::brand::kRuntimeMetadataFile, sunshine::brand::kLegacyRuntimeMetadataFile}) {
    std::string p = sunshine::fs::join_path(profile_dir, std::string(name));
    auto raw = sunshine::fs::read_file(p, 128 * 1024);
    if (!raw) continue;
    json obj = json::parse(*raw, nullptr, false);
    if (!obj.is_discarded() && obj.contains("authToken") && obj["authToken"].is_string()) {
      return obj["authToken"].get<std::string>();
    }
  }
  return "";
}

struct ParsedArgs {
  std::vector<std::string> pos;
  std::map<std::string, std::string> flags;
  std::set<std::string> bool_flags;
};

ParsedArgs parse_args(int argc, char** argv) {
  ParsedArgs out;
  for (int i = 1; i < argc; ++i) {
    std::string a = argv[i];
    if (a == "--") {
      for (int j = i + 1; j < argc; ++j) out.pos.push_back(argv[j]);
      break;
    }
    if (a.starts_with("--")) {
      std::string key = a.substr(2);
      auto eq = key.find('=');
      if (eq != std::string::npos) {
        out.flags[key.substr(0, eq)] = key.substr(eq + 1);
      } else if (i + 1 < argc && argv[i + 1][0] != '-') {
        static const std::set<std::string> kStandalone = {
            "json", "help", "full", "references", "no-parent", "now", "all",
            "unread-only", "wait", "version", "create", "force", "amend", "draft",
            "enter", "interrupt", "screen",
        };
        if (kStandalone.count(key)) {
          out.bool_flags.insert(key);
        } else {
          out.flags[key] = argv[++i];
        }
      } else {
        out.bool_flags.insert(key);
      }
    } else if (a == "-h") {
      out.bool_flags.insert("help");
    } else if (a == "-v" || a == "-V") {
      out.bool_flags.insert("version");
    } else {
      out.pos.push_back(a);
    }
  }
  return out;
}

std::string get_flag(const ParsedArgs& a, const std::string& k, const std::string& def = "") {
  auto it = a.flags.find(k);
  return it != a.flags.end() ? it->second : def;
}

bool has_flag(const ParsedArgs& a, const std::string& k) {
  return a.bool_flags.count(k) || a.flags.count(k);
}

std::optional<json> rpc_call(const std::string& profile_dir,
                             const std::string& method,
                             const json& params,
                             const json& caller,
                             std::string& err_code,
                             std::string& err_msg) {
  std::string sock = resolve_socket_path(profile_dir);
  sunshine::net::NdjsonUnixClient client(sock);
  if (!client.connect(5000)) {
    err_code = "runtime_unavailable";
    err_msg = "Sunshine daemon is not running or socket unreachable: " + sock;
    return std::nullopt;
  }
  std::string token = read_runtime_auth_token(profile_dir);
  json req{
      {"id", sunshine::generate_uuid_v4()},
      {"method", method},
      {"params", params},
      {"caller", caller},
  };
  if (!token.empty()) req["authToken"] = token;
  if (!client.send_json(req)) {
    err_code = "runtime_unavailable";
    err_msg = "Failed to send request to Sunshine daemon";
    return std::nullopt;
  }
  int timeout_ms = method == "agent.wait" ? params.value("timeoutSeconds", 60) * 1000 + 5000 : 60000;
  if (method == "terminal.sendPrompt") timeout_ms += params.value("waitSubmitMs", 0);
  auto resp = client.recv_json(timeout_ms);
  client.close();
  if (!resp) {
    err_code = "runtime_unavailable";
    err_msg = "Timed out waiting for Sunshine daemon response";
    return std::nullopt;
  }
  if (resp->contains("error") && (*resp)["error"].is_object()) {
    err_code = (*resp)["error"].value("code", "error");
    err_msg = (*resp)["error"].value("message", "RPC failed");
    return *resp;
  }
  if (resp->contains("result")) return (*resp)["result"];
  return *resp;
}

// Pre-dispatch shared-process caller adoption for Antigravity conversations.
bool adopt_caller_identity(const std::string& profile_dir,
                           const ParsedArgs& args,
                           json& caller,
                           std::string& err_code,
                           std::string& err_msg) {
  const char* agy_cid = std::getenv("ANTIGRAVITY_CONVERSATION_ID");
  const char* term_handle = std::getenv("ORCA_TERMINAL_HANDLE");
  if (!term_handle || term_handle[0] == '\0') term_handle = std::getenv("SUNSHINE_TERMINAL_HANDLE");
  const char* sess_id = std::getenv("SUNSHINE_SESSION_ID");
  if (!sess_id || sess_id[0] == '\0') sess_id = std::getenv("ORCA_SESSION_ID");
  const char* incarnation = std::getenv("SUNSHINE_PROCESS_INCARNATION");

  caller = json{
      {"kind", "cli"},
      {"handle", term_handle ? std::string(term_handle) : ""},
      {"orcaSessionId", sess_id ? std::string(sess_id) : ""},
      {"paneKey", ""},
      {"processIncarnation", incarnation ? std::string(incarnation) : ""},
  };

  if (agy_cid && agy_cid[0] != '\0') {
    std::string p1 = sunshine::fs::join_path(profile_dir, std::string("sunshine-sessions/") + agy_cid + ".json");
    std::string p2 = sunshine::fs::join_path(profile_dir, std::string("orca-sessions/") + agy_cid + ".json");
    std::string chosen = sunshine::fs::path_exists(p1) ? p1 : (sunshine::fs::path_exists(p2) ? p2 : "");
    if (chosen.empty()) {
      err_code = "session_tool_caller_missing";
      err_msg = "Antigravity caller metadata missing for conversation " + std::string(agy_cid);
      return false;
    }
    auto raw = sunshine::fs::read_file(chosen, 65536);
    if (!raw) {
      err_code = "session_tool_caller_unreadable";
      err_msg = "Unable to read session caller metadata: " + chosen;
      return false;
    }
    json meta = json::parse(*raw, nullptr, false);
    if (meta.is_discarded() || !meta.is_object()) {
      err_code = "session_tool_caller_unreadable";
      err_msg = "Malformed session caller metadata JSON";
      return false;
    }
    std::string tc_code, tc_msg;
    auto adopted = rpc_call(profile_dir, "agentSession.toolCaller", meta, caller, tc_code, tc_msg);
    if (!adopted) {
      err_code = "session_tool_caller_unavailable";
      err_msg = tc_msg;
      return false;
    }
    if (adopted->contains("error")) {
      err_code = (*adopted)["error"].value("code", "session_tool_caller_ended");
      err_msg = (*adopted)["error"].value("message", "Session tool caller ended");
      return false;
    }
    if (adopted->contains("sessionId") && (*adopted)["sessionId"].is_string()) {
      caller["orcaSessionId"] = (*adopted)["sessionId"];
    }
    if (adopted->contains("expectedConsumer") && has_flag(args, "consumer")) {
      if (get_flag(args, "consumer") != adopted->value("expectedConsumer", "")) {
        err_code = "consumer_fenced";
        err_msg = "Caller consumer flag does not match active session lease";
        return false;
      }
    }
  }
  return true;
}

std::string resolve_body_arg(const ParsedArgs& args) {
  std::string body = get_flag(args, "body");
  std::string bf = get_flag(args, "body-file");
  if (!bf.empty()) body = sunshine::fs::read_file(bf, 4 * 1024 * 1024).value_or(body);
  return body;
}

void print_help() {
  std::cout << "Sunshine CLI (" << sunshine::brand::kProductName << ")\n\n"
            << "Usage:\n"
            << "  sunshine status [--json]\n"
            << "  sunshine open [--json]\n"
            << "  sunshine skills list|get <name> [--reference <ref>|--references|--full] [--json]\n"
            << "  sunshine repo list|add|show|rm|update ...\n"
            << "  sunshine worktree list|create|show|rm|set ...\n"
            << "  sunshine terminal list|create|read|send|split|stop ...\n"
            << "  sunshine terminal send --terminal <handle> --text <text> --enter [--wait-submit <seconds>] [--retry-request <id>]\n"
            << "  sunshine agent installed|list|show|read|launch|send|wait ...\n"
            << "  sunshine orchestration <subcommand> [--slot-id <id>] [--full] [--json] [--retry-request <id>]\n"
            << "  sunshine mcp connect --id <id> --agent antigravity\n";
}

// All 30 hyphenated orchestration verbs mapped to RPC methods.
std::string map_orchestration_verb(const std::string& sub) {
  static const std::map<std::string, std::string> kMap = {
      {"run-create", "orchestration.runCreate"},
      {"run-list", "orchestration.runList"},
      {"run-show", "orchestration.runShow"},
      {"run-use", "orchestration.runUse"},
      {"run", "orchestration.run"},
      {"task-create", "orchestration.taskCreate"},
      {"task-update", "orchestration.taskUpdate"},
      {"task-list", "orchestration.taskList"},
      {"worker-start", "orchestration.workerStart"},
      {"worker-stop", "orchestration.workerStop"},
      {"worker-abandon", "orchestration.workerAbandon"},
      {"worker-release", "orchestration.workerRelease"},
      {"worker-retain", "orchestration.workerRetain"},
      {"worker-list", "orchestration.workerDockRead"},
      {"worker-show", "orchestration.workerDockResult"},
      {"worker-keep-open", "orchestration.workerKeepOpen"},
      {"worker-auto-close", "orchestration.workerAutoClose"},
      {"dispatch", "orchestration.dispatch"},
      {"send", "orchestration.send"},
      {"reply", "orchestration.reply"},
      {"inbox", "orchestration.inbox"},
      {"check", "orchestration.check"},
      {"ack", "orchestration.ack"},
      {"ask", "orchestration.ask"},
      {"gate-answer", "orchestration.gateAnswer"},
      {"gate-list", "orchestration.gateList"},
      {"status", "orchestration.status"},
      {"party-location", "orchestration.partyLocation"},
      {"party-open", "orchestration.partyOpen"},
      {"approval-answer", "orchestration.approvalAnswer"},
  };
  auto it = kMap.find(sub);
  return it != kMap.end() ? it->second : "";
}

}  // namespace

int main(int argc, char** argv) {
  ParsedArgs args = parse_args(argc, argv);
  bool json_mode = has_flag(args, "json");

  // Refuse stripped Phase 1 CLI commands BEFORE --help.
  std::string stripped_msg;
  if (is_stripped_command(args.pos, stripped_msg)) {
    return emit_error("phase1_surface_disabled", stripped_msg, json_mode, 1);
  }

  if (has_flag(args, "version")) {
    std::cout << sunshine::brand::kCliCommand << " " << sunshine::brand::kVersion << "\n";
    return 0;
  }
  if (args.pos.empty() || has_flag(args, "help")) {
    print_help();
    return 0;
  }

  const std::string& root = args.pos[0];
  const std::string sub = args.pos.size() > 1 ? args.pos[1] : "";

  if (root == "mcp" && sub == "connect") {
    return run_inert_mcp_server();
  }

  if (root == "skills") {
    if (sub == "list") {
      return emit_result(sunshine::services::SkillsService::cli_list(), json_mode);
    }
    if (sub == "get") {
      std::string name = args.pos.size() > 2 ? args.pos[2] : "";
      if (name.empty()) return emit_error("invalid_params", "Missing skill name", json_mode);
      json res = sunshine::services::SkillsService::cli_get(
          name, get_flag(args, "reference"), has_flag(args, "references"), has_flag(args, "full"));
      if (res.contains("error")) return emit_result(res, json_mode);
      if (json_mode) return emit_result(res, true);
      if (res.contains("references")) {
        for (const auto& r : res["references"]) std::cout << r.get<std::string>() << "\n";
      } else {
        std::cout << res.value("markdown", "") << "\n";
      }
      return 0;
    }
    return emit_error("invalid_command", "Unknown skills subcommand: " + sub, json_mode);
  }

  std::string profile_dir = sunshine::fs::default_profile_dir();
  if (root == "open") {
    auto launcher = desktop_launcher();
    if (const auto* background = std::getenv("ORCA_BACKGROUND_LAUNCH");
        background && std::string_view(background) == "1") {
      return emit_result(json{{"opened", false}, {"suppressedBackground", true},
                              {"launcherPath", launcher.empty() ? json(nullptr) : json(launcher)}}, json_mode);
    }
    if (launcher.empty()) {
      return emit_error("launcher_missing", "No Sunshine desktop found with this CLI", json_mode);
    }
    if (!start_desktop(launcher)) {
      return emit_error("launch_failed", "Could not start the Sunshine desktop", json_mode);
    }
    return emit_result(json{{"opened", true}}, json_mode);
  }

  json caller;
  std::string err_code, err_msg;
  if (!adopt_caller_identity(profile_dir, args, caller, err_code, err_msg)) {
    return emit_error(err_code, err_msg, json_mode, 1);
  }

  std::string method;
  json params = json::object();

  if (root == "status") {
    method = "status.get";
  } else if (root == "repo") {
    method = "repo." + (sub.empty() ? "list" : sub);
    if (args.pos.size() > 2) params["path"] = args.pos[2];
    if (has_flag(args, "path")) params["path"] = get_flag(args, "path");
  } else if (root == "worktree") {
    method = "worktree." + (sub.empty() ? "list" : sub);
    if (has_flag(args, "name")) params["name"] = get_flag(args, "name");
    if (has_flag(args, "repo")) params["repo"] = get_flag(args, "repo");
    if (has_flag(args, "agent")) params["startupAgent"] = get_flag(args, "agent");
    if (has_flag(args, "model")) params["model"] = get_flag(args, "model");
    if (has_flag(args, "effort")) params["effort"] = get_flag(args, "effort");
    if (has_flag(args, "prompt")) params["prompt"] = get_flag(args, "prompt");
    if (has_flag(args, "worktree")) params["worktree"] = get_flag(args, "worktree");
    if (has_flag(args, "no-parent")) params["noParent"] = true;
    if (has_flag(args, "retry-launch")) params["retryLaunch"] = get_flag(args, "retry-launch");
  } else if (root == "terminal") {
    method = "terminal." + (sub.empty() ? "list" : sub);
    if (args.pos.size() > 2) params["handle"] = args.pos[2];
    if (has_flag(args, "terminal")) params["terminal"] = get_flag(args, "terminal");
    for (auto key : {"enter", "interrupt", "screen"}) {
      if (has_flag(args, key)) params[key] = true;
    }
    for (auto key : {"cursor", "limit"}) {
      if (!has_flag(args, key)) continue;
      auto text = get_flag(args, key);
      auto end = text.data() + text.size();
      int64_t value = 0;
      auto parsed = std::from_chars(text.data(), end, value);
      if (parsed.ec != std::errc{} || parsed.ptr != end || value < 0 ||
          (std::string_view(key) == "limit" && (value < 1 || value > 2000))) {
        return emit_error("invalid_argument", std::string("Invalid terminal --") + key, json_mode);
      }
      params[key] = value;
    }
    if (has_flag(args, "expected-incarnation-id")) params["expectedIncarnationId"] = get_flag(args, "expected-incarnation-id");
    if (has_flag(args, "worktree")) params["worktree"] = get_flag(args, "worktree");
    if (has_flag(args, "command")) params["command"] = get_flag(args, "command");
    if (has_flag(args, "text")) params["text"] = get_flag(args, "text");
    if (args.pos.size() > 3 && sub == "send") params["text"] = args.pos[3];
    bool prompt = sub == "send" && !params.value("text", "").empty() &&
                  params.value("enter", false) && !params.value("interrupt", false);
    if (!prompt && (has_flag(args, "retry-request") || has_flag(args, "wait-submit"))) {
      return emit_error("invalid_argument", "Prompt recovery requires text and Enter without interrupt", json_mode);
    }
    if (prompt) {
      method = "terminal.sendPrompt";
      if (has_flag(args, "retry-request")) params["retryRequestId"] = get_flag(args, "retry-request");
      else params["promptRequestId"] = sunshine::generate_uuid_v4();
      if (has_flag(args, "wait-submit")) {
        auto text = get_flag(args, "wait-submit");
        auto end = text.data() + text.size();
        int seconds = 0;
        auto parsed = std::from_chars(text.data(), end, seconds);
        if (parsed.ec != std::errc{} || parsed.ptr != end || seconds < 1 || seconds > 3600) {
          return emit_error("invalid_argument", "Use an integer from 1 to 3600 for --wait-submit", json_mode);
        }
        params["waitSubmitMs"] = seconds * 1000;
      }
    }
  } else if (root == "agent") {
    method = "agent." + (sub.empty() ? "list" : sub);
    if (sub == "show" || sub == "read" || sub == "send" || sub == "wait") {
      if (args.pos.size() > 2) {
        if (sub == "wait") params["requestId"] = args.pos[2];
        else params["sessionId"] = args.pos[2];
      }
      if (sub == "send" && args.pos.size() > 3) params["text"] = args.pos[3];
    }
    if (has_flag(args, "agent")) params["agent"] = get_flag(args, "agent");
    if (has_flag(args, "worktree")) params["worktree"] = get_flag(args, "worktree");
    if (has_flag(args, "prompt")) params["prompt"] = get_flag(args, "prompt");
    if (has_flag(args, "model")) params["model"] = get_flag(args, "model");
    if (has_flag(args, "effort")) params["effort"] = get_flag(args, "effort");
    if (has_flag(args, "surface")) params["surface"] = get_flag(args, "surface");
    if (has_flag(args, "now")) params["priority"] = "now";
    if (has_flag(args, "retry-launch")) params["retryLaunch"] = get_flag(args, "retry-launch");
    if (has_flag(args, "retry-request")) params["retryRequestId"] = get_flag(args, "retry-request");
    if (has_flag(args, "cwd")) params["cwd"] = get_flag(args, "cwd");
    if (has_flag(args, "mode")) params["mode"] = get_flag(args, "mode");
    if (has_flag(args, "text")) params["text"] = get_flag(args, "text");
    if (has_flag(args, "id")) params["sessionId"] = get_flag(args, "id");
    if (has_flag(args, "request-id")) params["requestId"] = get_flag(args, "request-id");
    for (const auto& key : {"timeout", "limit"}) {
      if (!has_flag(args, key)) continue;
      auto text = get_flag(args, key);
      int value = 0;
      auto end = text.data() + text.size();
      auto parsed = std::from_chars(text.data(), end, value);
      bool timeout = std::string_view(key) == "timeout";
      int max = timeout ? 600 : 100;
      if (parsed.ec != std::errc{} || parsed.ptr != end || value < 1 || value > max) {
        return emit_error("invalid_argument", std::string("--") + key + " must be between 1 and " + std::to_string(max), json_mode);
      }
      params[timeout ? "timeoutSeconds" : "limit"] = value;
    }
  } else if (root == "orchestration") {
    method = map_orchestration_verb(sub);
    if (method.empty()) {
      return emit_error("invalid_command", "Unknown orchestration subcommand: " + sub, json_mode);
    }
    for (const auto& [k, v] : args.flags) {
      if (k == "slot-id") params["slotId"] = v;
      else if (k == "request-id") params["requestId"] = v;
      else if (k == "task-title") params["taskTitle"] = v;
      else if (k == "run-id") params["runId"] = v;
      else if (k == "task-id") params["taskId"] = v;
      else if (k == "dispatch-id") params["dispatchId"] = v;
      else if (k == "reply-to") params["replyTo"] = v;
      else if (k == "retry-request") params["retryRequestId"] = v;
      else if (k == "retry-launch") params["retryLaunch"] = v;
      else if (k == "body-file") continue;
      else params[k] = v;
    }
    std::string body = resolve_body_arg(args);
    if (!body.empty()) params["body"] = body;
    if (has_flag(args, "full")) params["full"] = true;
    if (has_flag(args, "unread-only")) params["unreadOnly"] = true;
  } else {
    return emit_error("invalid_command", "Unknown command: " + root, json_mode);
  }

  auto res = rpc_call(profile_dir, method, params, caller, err_code, err_msg);
  if (!res) {
    if (params.contains("promptRequestId")) {
      err_msg += ". Check the same input with --retry-request " + params.at("promptRequestId").get<std::string>();
    }
    return emit_error(err_code, err_msg, json_mode, 1);
  }
  int rc = emit_result(*res, json_mode);
  if (!rc && (method == "terminal.send" || method == "terminal.sendPrompt") &&
      res->contains("send") && !res->at("send").value("accepted", false)) return 1;
  if (rc == 0 && method == "agent.wait" && res->contains("status")) {
    return (*res)["status"] == "done" ? 0 : (*res)["status"] == "timed_out" ? 2 : 1;
  }
  return rc;
}
