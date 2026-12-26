#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "crypto/crypto.hpp"
#include "orchestration/orchestration_db.hpp"
#include "orchestration/personal_service.hpp"
#include "orchestration/two_layer_guard.hpp"
#include "services/bundled_skills_data.hpp"
#include "services/skills_service.hpp"
#include "storage/layout_store.hpp"
#include "storage/profile_store.hpp"
#include "storage/settings_store.hpp"

#include <unistd.h>

#include <cstdlib>
#include <filesystem>
#include <string>

extern void report_failure(const char* file, int line, const std::string& expr);
#define CHECK(cond) do { if (!(cond)) report_failure(__FILE__, __LINE__, #cond); } while (0)

void run_storage_orchestration_tests() {
  namespace fs_std = std::filesystem;
  using namespace sunshine;

  // Bundled skill digests must match released digests exactly.
  CHECK(skills_data::kBundledStubCount == 2);
  for (size_t i = 0; i < skills_data::kBundledStubCount; ++i) {
    const auto& s = skills_data::kBundledStubs[i];
    std::string digest = crypto::sha256_hex(s.text);
    CHECK(digest == s.sha256);
    if (s.name == brand::kCliSkillName) CHECK(digest == brand::kCliSkillDigest);
    if (s.name == brand::kOrchestrationSkillName) CHECK(digest == brand::kOrchestrationSkillDigest);
  }

  std::string tmp = "/tmp/sunshine-cpp-test-orch-" + std::to_string(::getpid());
  fs_std::remove_all(tmp);
  fs::ensure_dir(tmp, 0700);

  orchestration::OrchestrationDb db(tmp);
  CHECK(db.open());
  orchestration::DispatchContext d;
  d.dispatch_id = "disp_1";
  d.run_id = "run_1";
  d.task_id = "task_1";
  d.depth = 1;
  d.coordinator_address = "sunshine_session_id:leader_1";
  d.assignee_orca_session_id = "worker_1";
  d.assignee_handle = "term_worker_1";
  d.process_incarnation = "inc_1";
  d.status = "completed";  // Settled rows MUST still be enforced!
  CHECK(db.insert_dispatch(d));
  CHECK(db.worker_dock_revision() >= 1);

  orchestration::TwoLayerGuard guard(db);
  orchestration::CallerIdentity l2{"cli", "worker_1", "term_worker_1", "", "inc_1"};
  orchestration::CallerIdentity desktop{"desktop", "", "", "", ""};

  // Desktop exempt.
  CHECK(guard.check_rpc("orchestration.workerStart", json::object(), desktop).allowed);
  // L2 nested launch denied.
  auto v1 = guard.check_rpc("agent.launch", json::object(), l2);
  CHECK(!v1.allowed && v1.error_code == "nested_worker_depth_exceeded");
  auto v2 = guard.check_rpc("orchestration.workerStop", json::object(), l2);
  CHECK(!v2.allowed && v2.error_code == "two_layer_topology_violation");
  auto v3 = guard.check_rpc("agent.send", json::object(), l2);
  CHECK(!v3.allowed && v3.error_code == "phase1_surface_disabled");
  // Star-only send: leader allowed, sibling denied.
  CHECK(guard.check_rpc("orchestration.send", json{{"to", "sunshine_session_id:leader_1"}}, l2).allowed);
  CHECK(guard.check_rpc("orchestration.send", json{{"to", "run:run_1"}}, l2).allowed);
  auto v4 = guard.check_rpc("orchestration.send", json{{"to", "term_sibling_2"}}, l2);
  CHECK(!v4.allowed && v4.error_code == "two_layer_topology_violation");
  // Cross-pane terminal.send denied.
  auto v5 = guard.check_rpc("terminal.send", json{{"handle", "term_other"}}, l2);
  CHECK(!v5.allowed && v5.error_code == "two_layer_topology_violation");

  CHECK(guard.check_rpc("terminal.send", json{{"terminal", "term_worker_1"}}, l2).allowed);
  CHECK(!guard.check_rpc("terminal.paste", json{{"terminal", "term_other"}}, l2).allowed);
  CHECK(!guard.check_rpc("terminal.send", json{{"handle", "term_worker_1"}, {"terminal", "term_other"}}, l2).allowed);

  CHECK(guard.check_rpc("terminal.stop", json{{"terminal", "term_worker_1"}}, l2).allowed);
  CHECK(!guard.check_rpc("terminal.stop", json{{"worktree", "current"}}, l2).allowed);
  CHECK(!guard.check_rpc("terminal.closePane", json{{"handle", "term_other"}}, l2).allowed);
  CHECK(!guard.check_rpc("terminal.stopExact", json{{"expectedPtyIds", {"term_other"}}}, l2).allowed);
  CHECK(guard.check_rpc("terminal.stopExact", json{{"expectedPtyIds", {"term_worker_1"}}}, l2).allowed);

  // Recycled pane guarded by process_incarnation.
  orchestration::CallerIdentity recycled{"cli", "", "term_worker_1", "", "inc_NEW"};
  CHECK(guard.check_rpc("agent.launch", json::object(), recycled).allowed);

  // Personal roster .orca v1 read-only fallback -> .sunshine v2 save & wave-drain hot reload.
  std::string repo = tmp + "/repo";
  fs::ensure_dir(repo + "/.orca", 0755);
  fs::write_file_atomic(repo + "/.orca/orchestration.json",
                        R"({"version":1,"revision":1,"leader":{"id":"lead","agent":"claude","name":"Lead"},"workers":[{"id":"w1","agent":"codex","name":"W1"}]})");
  storage::ProfileStore profile(tmp);
  CHECK(profile.open());
  storage::SettingsStore settings(profile);
  settings.load();
  orchestration::PersonalService personal(settings);
  auto snap1 = personal.get_repo_snapshot(json{{"repoPath", repo}});
  CHECK(snap1["hasProjectOverride"] == true);
  CHECK(snap1["config"]["version"] == 2);
  personal.record_baton_dispatched(json{{"repoPath", repo}, {"dispatchId", "d1"}});
  auto edited = personal.save_repo_slots(json{{"repoPath", repo}, {"slots", snap1["config"]["slots"]}});
  CHECK(edited["state"]["pendingHotReload"] == true);
  CHECK(fs::is_regular_file(repo + "/.sunshine/orchestration.json"));
  auto drained = personal.record_wave_drained(json{{"repoPath", repo}});
  CHECK(drained["state"]["pendingHotReload"] == false);

  // LayoutStore PublishedWorkspaceLayout contract, startPane binding, splits, and live PTY reconciliation.
  storage::LayoutStore layout(profile);
  layout.load();
  int spawned = 0;
  std::set<std::string> live_ptys;
  layout.set_pty_hooks(
      [&](const std::string&, const std::string&, const std::string&, const std::string&) {
        std::string id = "pty_test_" + std::to_string(++spawned);
        live_ptys.insert(id);
        return id;
      },
      [&]() { return live_ptys; },
      [&](const std::string& id) { live_ptys.erase(id); });
  json emitted;
  layout.subscribe([&](const json& ev) { emitted = ev; });
  std::string lerr;
  auto snap0 = layout.snapshot();
  CHECK(snap0["type"] == "snapshot" && snap0["workspaces"].is_array());
  auto created = layout.apply(
      json{{"command", {{"type", "createTerminalTab"}, {"workspace", "ws-1"}, {"tabId", "t1"}, {"leafId", "l1"}, {"groupId", "g1"}}}},
      lerr);
  CHECK(lerr.empty() && created["ok"] == true && created["result"]["tabId"] == "t1");
  CHECK(emitted["type"] == "workspace" && emitted["key"] == "ws-1");
  auto started = layout.apply(
      json{{"command", {{"type", "startPane"}, {"workspace", "ws-1"}, {"tabId", "t1"}, {"paneKey", "t1:l1"}}}},
      lerr);
  CHECK(started["ok"] == true && started["result"]["ptyId"] == "pty_test_1");
  CHECK(emitted["layout"]["tabs"][0]["terminal"]["panes"][0]["terminalHandle"] == "pty_test_1");
  auto split_grp = layout.apply(
      json{{"command", {{"type", "createTerminalTab"}, {"workspace", "ws-1"}, {"tabId", "t2"}, {"leafId", "l2"}, {"groupId", "g2"}, {"split", {{"besideGroupId", "g1"}, {"direction", "right"}}}}}},
      lerr);
  CHECK(split_grp["ok"] == true);
  CHECK(emitted["layout"]["groupLayout"]["type"] == "split");
  CHECK(emitted["layout"]["groupLayout"]["direction"] == "horizontal");
  live_ptys.clear();
  layout.reconcile_live_ptys();
  auto lsnap1 = layout.snapshot();
  const auto& ws1 = lsnap1["workspaces"][0]["layout"];
  CHECK(ws1["tabs"][0]["terminal"]["panes"][0]["status"] == "sleeping");
  CHECK(!ws1["tabs"][0]["terminal"]["panes"][0].contains("terminalHandle"));

  fs_std::remove_all(tmp);
}
