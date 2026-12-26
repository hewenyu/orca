#include "daemon/rpc_terminal.hpp"

#include "common/fs_atomic.hpp"
#include "pty/pty_host.hpp"
#include "pty/terminal_selector.hpp"

namespace sunshine::daemon {
namespace {

using Inventory = std::map<std::string, std::string>;

json failure(const std::string& code, const std::string& message) {
  return {{"error", {{"code", code}, {"message", message}}}};
}

json ids(const Inventory& inventory) {
  json list = json::array();
  for (auto& [id, _] : inventory) list.push_back(id);
  return list;
}

std::optional<Inventory> live_terminals(pty::PtyClient& pty, const std::string& workspace) {
  auto reply = pty.request("list", {{"worktreeId", workspace}, {"includeExited", false}}, 5000);
  if (!reply || !reply->value("ok", false) || !reply->contains("result")) return std::nullopt;
  auto& result = reply->at("result");
  if (!result.contains("sessions") || !result["sessions"].is_array()) return std::nullopt;
  Inventory live;
  for (auto& t : result["sessions"]) {
    if (t.value("worktreeId", "") != workspace || !t.value("isAlive", false)) continue;
    auto id = t.value("ptyId", "");
    auto instance = t.value("incarnationId", "");
    if (id.empty() || instance.empty() || !live.emplace(id, instance).second) return std::nullopt;
  }
  return live;
}

std::string resolve_scope(storage::CatalogStore& catalog, const std::string& selector) {
  auto id = selector.starts_with("id:") ? selector.substr(3) : selector;
  if (id.empty() || id == "global-floating-terminal") return id;
  auto list = catalog.list_worktrees("", true);
  std::set<std::string> matched;
  for (auto& wt : list.at("worktrees")) {
    if (wt.value("id", "") == id) return id;
    if (!selector.starts_with("id:") &&
        (wt.value("path", "") == selector || wt.value("displayName", "") == selector)) {
      matched.insert(wt.at("id").get<std::string>());
    }
  }
  return matched.size() == 1 ? *matched.begin() : "";
}

}  // namespace

json RpcTerminal::stop_terminals(const std::string& method, const json& p) {
  const bool exact = method == "terminal.stopExact";
  const bool scoped = p.contains("worktree") || p.contains("worktreeId");
  const bool named = p.contains("terminal") || p.contains("handle") || p.contains("terminalHandle") || p.contains("ptyId");
  for (auto key : {"worktree", "worktreeId", "expectedIncarnationId"}) {
    if (p.contains(key) && (!p.at(key).is_string() || p.at(key).get_ref<const std::string&>().empty())) {
      return failure("invalid_argument", "A nonempty workspace or process identifier is required");
    }
  }
  for (auto key : {"targetOnly", "keepHistory"}) {
    if (p.contains(key) && (!exact || !p.at(key).is_boolean())) {
      return failure("invalid_argument", "Only an exact terminal stop supports these options");
    }
  }
  auto single = pty::terminal_selector(p);
  auto expected = p.value("expectedIncarnationId", "");
  if ((named && single.empty()) || (exact && (!scoped || named)) || (!exact && p.contains("expectedPtyIds")) ||
      (!named && !exact && (!scoped || method != "terminal.stop" || !expected.empty()))) {
    return failure("invalid_argument", "Select a single terminal or a specific workspace");
  }
  std::string ws;
  if (scoped) {
    ws = resolve_scope(catalog_, p.value("worktree", p.value("worktreeId", "")));
    if (ws.empty() || (p.contains("worktreeId") && ws != resolve_scope(catalog_, p.at("worktreeId")))) {
      return failure("invalid_argument", "Missing, ambiguous or conflicting workspace");
    }
  }
  auto target_only = exact && p.value("targetOnly", false);
  if (exact) {
    auto selection = p.value("expectedPtyIds", json::array());
    if (!selection.is_array() || selection.size() != 1 || !selection.front().is_string() ||
        selection.front().get_ref<const std::string&>().empty()) {
      return failure("terminal_exact_stop_requires_single_pty", "Select exactly one terminal");
    }
    single = selection.front().get<std::string>();
  }
  json result{{"ok", true}, {"stopped", 0}, {"stoppedPtyIds", json::array()}};
  auto unavailable = failure("terminal_liveness_unavailable", "Could not verify live terminals");
  if (!pty_.is_connected() && !fs::path_exists(pty::pty_socket_path(pty_.profile_dir()))) {
    if (exact) return unavailable;
    if (scoped) result["postStopVerified"] = false;
    return result;
  }
  if (!pty_.ensure_connected(3000)) return unavailable;

  Inventory targets;
  if (scoped) {
    auto live = live_terminals(pty_, ws);
    if (!live) return unavailable;
    result["livePtyIds"] = ids(*live);
    if (single.empty()) targets = *live;
    else {
      auto found = live->find(single);
      if (found == live->end() || (exact && !target_only && live->size() != 1) ||
          (!expected.empty() && expected != found->second)) {
        return failure("terminal_stop_pty_set_mismatch", "The terminal selection changed. Refresh the workspace.");
      }
      targets.insert(*found);
    }
  } else {
    targets.emplace(single, expected);
  }

  std::set<std::string> stopped;
  for (const auto& [id, incarnation] : targets) {
    json request{{"ptyId", id}, {"incarnationId", incarnation}};
    if (scoped) request["worktreeId"] = ws;
    if (exact) {
      request["onlyLiveInWorktree"] = !target_only;
      request["keepHistory"] = p.value("keepHistory", false);
    }
    auto reply = pty_.request(scoped ? "stopScoped" : "kill", request, 5000);
    if (reply && reply->value("ok", false) && reply->at("result").value("stopped", false)) {
      stopped.insert(id);
    } else if (exact) {
      return failure("terminal_exact_stop_failed", "The selected terminal could not be stopped");
    }
  }
  result["stopped"] = stopped.size();
  result["stoppedPtyIds"] = stopped;
  if (!scoped) return result;
  if (!stopped.empty()) layout_.mark_stopped(ws, stopped);
  auto remaining = live_terminals(pty_, ws);
  const bool require_empty = single.empty() || (exact && !target_only);
  const bool verified = remaining && (require_empty ? remaining->empty() : !remaining->contains(single));
  result["postStopVerified"] = verified;
  if (remaining) result["remainingLivePtyIds"] = ids(*remaining);
  if (!verified) {
    result["ok"] = false;
    result["postStopFailure"] = remaining ? "terminal_exact_stop_still_live" : "terminal_liveness_unavailable";
  }
  return result;
}

}  // namespace sunshine::daemon
