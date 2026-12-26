#include "orchestration/two_layer_guard.hpp"

#include "common/brand.hpp"
#include "pty/terminal_selector.hpp"

#include <set>

namespace sunshine::orchestration {
namespace {

bool matches_session_addr(const std::string& target, const std::string& session_id) {
  if (session_id.empty()) return false;
  return target == session_id ||
         target == std::string(brand::kSessionAddressPrefix) + session_id ||
         target == std::string(brand::kLegacySessionAddressPrefix) + session_id;
}

std::string strip_session_prefix(const std::string& addr) {
  if (addr.starts_with(brand::kSessionAddressPrefix)) {
    return addr.substr(brand::kSessionAddressPrefix.size());
  }
  if (addr.starts_with(brand::kLegacySessionAddressPrefix)) {
    return addr.substr(brand::kLegacySessionAddressPrefix.size());
  }
  return addr;
}

bool is_self_target(const CallerIdentity& caller, const std::string& target) {
  if (target.empty()) return true;
  if (!caller.handle.empty() && target == caller.handle) return true;
  if (!caller.orca_session_id.empty() && matches_session_addr(target, caller.orca_session_id)) return true;
  return false;
}

}  // namespace

bool TwoLayerGuard::is_coordinator_target(const DispatchContext& l2, const std::string& target) {
  if (target.empty()) return false;
  if (!l2.run_id.empty() && target == "run:" + l2.run_id) return true;
  if (!l2.coordinator_address.empty()) {
    if (target == l2.coordinator_address) return true;
    std::string coord_sid = strip_session_prefix(l2.coordinator_address);
    if (matches_session_addr(target, coord_sid)) return true;
  }
  return false;
}

GuardVerdict TwoLayerGuard::check_rpc(const std::string& method,
                                      const json& params,
                                      const CallerIdentity& caller) const {
  if (caller.kind == "desktop" || caller.kind == "mobile") {
    return GuardVerdict{true, "", ""};
  }
  auto l2 = db_.find_l2_dispatch_for_caller(caller);
  if (!l2) {
    return GuardVerdict{true, "", ""};
  }

  // Invariant 4a: L2 calling agent.send -> phase1_surface_disabled.
  if (method == "agent.send") {
    return GuardVerdict{false, "phase1_surface_disabled",
                        "Dispatched Layer 2 workers cannot call agent.send; use orchestration reply/send to your Layer 1 leader."};
  }

  // Invariant 3a: Nested worker/agent/session creation -> nested_worker_depth_exceeded.
  static const std::set<std::string> kAlwaysNestedDenied = {
      "orchestration.workerStart",
      "orchestration.runCreate",
      "orchestration.runUse",
      "orchestration.run",
      "orchestration.dispatch",
      "agent.launch",
      "agent.launchReplay",
      "terminal.createAgentSession",
      "terminal.ensureAgentSession",
      "agentSession.create",
      "agentSession.ensure",
  };
  if (kAlwaysNestedDenied.count(method)) {
    return GuardVerdict{false, "nested_worker_depth_exceeded",
                        "Strict two-layer topology forbids Layer 2 workers from launching nested agents or runs."};
  }
  if ((method == "worktree.create" || method == "workspace.create") &&
      (params.contains("startupAgent") || params.contains("agent"))) {
    return GuardVerdict{false, "nested_worker_depth_exceeded",
                        "Layer 2 workers cannot create workspaces with startup agents."};
  }
  if (method == "terminal.create" &&
      (params.contains("launchAgent") || params.contains("resumeProviderSession") ||
       params.contains("command") || params.contains("launchConfig"))) {
    return GuardVerdict{false, "nested_worker_depth_exceeded",
                        "Layer 2 workers cannot spawn terminals with launch agents or commands."};
  }
  if ((method == "terminal.split" || method == "terminal.splitRight" || method == "terminal.splitDown") &&
      params.contains("command") && !params.value("command", "").empty()) {
    return GuardVerdict{false, "nested_worker_depth_exceeded",
                        "Layer 2 workers cannot split terminals with commands."};
  }

  // Invariant 3b: Lifecycle control over other workers -> two_layer_topology_violation.
  static const std::set<std::string> kControlDenied = {
      "orchestration.workerStop",
      "orchestration.workerDockStop",
      "orchestration.workerDockAcknowledge",
      "orchestration.approvalAnswer",
      "orchestration.workerAbandon",
      "orchestration.workerRelease",
      "orchestration.workerRetain",
  };
  if (kControlDenied.count(method)) {
    return GuardVerdict{false, "two_layer_topology_violation",
                        "Layer 2 workers cannot stop, abandon, release, or retain workers."};
  }

  // Invariant 2: Star-only orchestration.send & orchestration.reply (even if --from omitted).
  if (method == "orchestration.send" || method == "orchestration.reply") {
    std::string to = params.value("to", "");
    if (method == "orchestration.reply" && to.empty()) {
      // Reply targets the sender of the referenced message.
      return GuardVerdict{true, "", ""};
    }
    if (!is_coordinator_target(*l2, to)) {
      return GuardVerdict{false, "two_layer_topology_violation",
                          "Layer 2 workers may only message run:<own> or their owning Layer 1 leader."};
    }
    return GuardVerdict{true, "", ""};
  }

  // A worker stopping its own terminal cannot extend that request to the whole workspace.
  if (method == "terminal.stop" || method == "terminal.closePane" || method == "terminal.stopExact") {
    std::string target = pty::terminal_selector(params);
    if (method == "terminal.stopExact") {
      const auto ids = params.value("expectedPtyIds", json::array());
      target = ids.is_array() && ids.size() == 1 && ids.front().is_string() ? ids.front().get<std::string>() : "";
    }
    if (target.empty() || target != caller.handle) {
      return GuardVerdict{false, "two_layer_topology_violation",
                          "Layer 2 workers cannot stop other terminals."};
    }
  }

  // Invariant 4b: Cross-pane/session terminal.send or agentSession.send|sendRecorded.
  if (method == "terminal.send" || method == "terminal.paste") {
    std::string target = pty::terminal_selector(params);
    if (target.empty() || !is_self_target(caller, target)) {
      return GuardVerdict{false, "two_layer_topology_violation",
                          "Layer 2 workers cannot send input to another terminal pane."};
    }
  }
  if (method == "agentSession.send" || method == "agentSession.sendRecorded") {
    const auto& identity = params.contains("envelope") ? params.at("envelope") : params;
    std::string target = identity.is_object() && identity.contains("sessionId") && identity["sessionId"].is_string()
        ? identity["sessionId"].get<std::string>() : "";
    if (!is_self_target(caller, target)) {
      return GuardVerdict{false, "two_layer_topology_violation",
                          "Layer 2 workers cannot send messages to another agent session."};
    }
  }

  return GuardVerdict{true, "", ""};
}

}  // namespace sunshine::orchestration
