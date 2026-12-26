#include "orchestration/personal_service.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/uuid.hpp"

#include <unistd.h>

namespace sunshine::orchestration {
namespace {

std::string primary_config_path(const std::string& repo_path) {
  return fs::join_path(fs::join_path(repo_path, std::string(brand::kRepoConfigDir)),
                       std::string(brand::kRepoOrchestrationFile));
}

std::string legacy_config_path(const std::string& repo_path) {
  return fs::join_path(fs::join_path(repo_path, std::string(brand::kLegacyRepoConfigDir)),
                       std::string(brand::kRepoOrchestrationFile));
}

json upgrade_v1_to_v2(const json& raw) {
  if (!raw.is_object()) return json{{"version", 2}, {"revision", 1}, {"slots", storage::default_agent_slots()}};
  int ver = raw.value("version", 1);
  if (ver >= 2 && raw.contains("slots") && raw["slots"].is_array()) {
    json out = raw;
    out["version"] = 2;
    out["revision"] = raw.value("revision", 1);
    out["slots"] = storage::normalize_agent_slots(raw["slots"]);
    return out;
  }
  json slots = json::array();
  if (raw.contains("leader") && raw["leader"].is_object()) {
    json l = raw["leader"];
    l["role"] = "leader";
    if (!l.contains("id")) l["id"] = "leader";
    slots.push_back(l);
  }
  if (raw.contains("workers") && raw["workers"].is_array()) {
    for (const auto& w : raw["workers"]) {
      if (!w.is_object()) continue;
      json nw = w;
      nw["role"] = "worker";
      slots.push_back(nw);
    }
  }
  if (raw.contains("slots") && raw["slots"].is_array() && slots.empty()) {
    slots = raw["slots"];
  }
  return json{
      {"version", 2},
      {"revision", raw.value("revision", 1)},
      {"slots", storage::normalize_agent_slots(slots)},
  };
}

json split_roster(const json& slots, const std::string& source) {
  json leader = nullptr;
  json workers = json::array();
  if (slots.is_array()) {
    for (const auto& s : slots) {
      if (!s.is_object()) continue;
      if (s.value("role", "worker") == "leader" && leader.is_null()) {
        leader = s;
      } else {
        workers.push_back(s);
      }
    }
  }
  return json{
      {"source", source},
      {"leader", leader},
      {"workers", workers},
  };
}

}  // namespace

PersonalService::PersonalService(storage::SettingsStore& settings) : settings_(settings) {}

json PersonalService::load_repo_override(const std::string& repo_path,
                                         bool& has_override,
                                         std::string& source_path) const {
  has_override = false;
  source_path.clear();
  if (repo_path.empty()) return nullptr;
  std::string primary = primary_config_path(repo_path);
  std::string legacy = legacy_config_path(repo_path);
  std::string chosen;
  if (fs::is_regular_file(primary)) chosen = primary;
  else if (fs::is_regular_file(legacy)) chosen = legacy;
  if (chosen.empty()) return nullptr;
  auto raw_txt = fs::read_file(chosen, 2 * 1024 * 1024);
  if (!raw_txt) return nullptr;
  json parsed = json::parse(*raw_txt, nullptr, false);
  if (parsed.is_discarded() || !parsed.is_object()) return nullptr;
  has_override = true;
  source_path = chosen;
  return upgrade_v1_to_v2(parsed);
}

bool PersonalService::check_registered(const std::string& repo_path) const {
  if (!is_registered_) return true;
  if (repo_path.empty()) return false;
  return is_registered_(repo_path);
}

json PersonalService::build_snapshot_locked(const std::string& repo_path) {
  bool has_override = false;
  std::string source_path;
  json override_cfg = load_repo_override(repo_path, has_override, source_path);
  json global_settings = settings_.get_settings(false);
  json gs_inner = global_settings.contains("settings") && global_settings["settings"].is_object()
                      ? global_settings["settings"]
                      : global_settings;
  json global_slots = gs_inner.contains("personalAgentSlots")
                          ? storage::normalize_agent_slots(gs_inner["personalAgentSlots"])
                          : storage::default_agent_slots();

  json active_config = has_override
                           ? override_cfg
                           : json{{"version", 2}, {"revision", 0}, {"slots", global_slots}};

  auto& st = states_[repo_path];
  if (!st.has_active_run && has_override) {
    st.applied_revision = active_config.value("revision", 1);
  }
  json active_run = nullptr;
  if (st.has_active_run) {
    active_run = json{
        {"runId", st.run_id},
        {"appliedRevision", st.applied_revision},
        {"activeDispatches", static_cast<int>(st.in_flight_dispatches.size())},
        {"inFlightWorkerDispatchIds", st.in_flight_dispatches},
        {"lastBaton", st.last_baton},
    };
  }
  return json{
      {"repoPath", repo_path},
      {"hasProjectOverride", has_override},
      {"configPath", source_path.empty() ? json(primary_config_path(repo_path)) : json(source_path)},
      {"config", active_config},
      {"state",
       {
           {"mode", st.mode},
           {"activeDevRun", active_run},
           {"pendingHotReload", st.pending_hot_reload},
       }},
      {"effectiveRoster", split_roster(active_config["slots"], has_override ? "project" : "global")},
  };
}

void PersonalService::notify_repo(const std::string& repo_path, const json& snapshot) {
  std::vector<std::function<void(const json&)>> callbacks;
  {
    std::lock_guard<std::mutex> lk(mu_);
    for (const auto& [_, entry] : subs_) {
      if (entry.first.empty() || entry.first == repo_path) callbacks.push_back(entry.second);
    }
  }
  for (const auto& cb : callbacks) {
    if (cb) cb(snapshot);
  }
}

json PersonalService::get_repo_snapshot(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  std::lock_guard<std::mutex> lk(mu_);
  return build_snapshot_locked(repo);
}

json PersonalService::init_repo_config(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  json snap = get_repo_snapshot(params);
  if (snap.value("hasProjectOverride", false)) return snap;
  return save_repo_slots(json{{"repoPath", repo}, {"slots", snap["config"]["slots"]}});
}

json PersonalService::save_repo_config(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  json draft = params.value("draft", json::object());
  json slots = draft.contains("slots") ? draft["slots"] : params.value("slots", json::array());
  return save_repo_slots(json{{"repoPath", repo}, {"slots", slots}});
}

json PersonalService::get_effective_roster(const json& params) {
  json snap = get_repo_snapshot(params);
  if (snap.contains("error")) return snap;
  return snap["effectiveRoster"];
}

json PersonalService::set_mode(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  std::string mode = params.value("mode", "dev");
  if (mode != "create" && mode != "dev") mode = "dev";
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    states_[repo].mode = mode;
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::save_repo_slots(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  if (repo.empty() || !params.contains("slots") || !params["slots"].is_array()) {
    return json{{"error", {{"code", "invalid_params"}, {"message", "repoPath and slots array required"}}}};
  }
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    bool has_override = false;
    std::string source_path;
    json cur = load_repo_override(repo, has_override, source_path);
    int next_rev = has_override ? (cur.value("revision", 0) + 1) : 1;
    json next_cfg{
        {"version", 2},
        {"revision", next_rev},
        {"slots", storage::normalize_agent_slots(params["slots"])},
        {"updatedAt", now_iso8601_utc()},
    };
    std::string dir = fs::join_path(repo, std::string(brand::kRepoConfigDir));
    std::string file = primary_config_path(repo);
    if (!fs::ensure_dir(dir, 0755) || !fs::write_file_atomic(file, next_cfg.dump(2) + "\n", 0644)) {
      return json{{"error", {{"code", "io_error"}, {"message", "Failed to write " + file}}}};
    }
    auto& st = states_[repo];
    if (st.has_active_run && !st.in_flight_dispatches.empty()) {
      st.pending_hot_reload = true;
    } else if (st.has_active_run) {
      st.applied_revision = next_rev;
      st.pending_hot_reload = false;
    }
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::reset_repo_slots(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    ::unlink(primary_config_path(repo).c_str());
    ::unlink(legacy_config_path(repo).c_str());
    auto& st = states_[repo];
    st.pending_hot_reload = false;
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::start_dev_run(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    bool has_override = false;
    std::string sp;
    json cfg = load_repo_override(repo, has_override, sp);
    auto& st = states_[repo];
    st.mode = "dev";
    st.has_active_run = true;
    st.run_id = params.value("runId", "run_" + generate_uuid_v4().substr(0, 8));
    st.applied_revision = has_override ? cfg.value("revision", 1) : 0;
    st.in_flight_dispatches.clear();
    st.pending_hot_reload = false;
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::record_baton_dispatched(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  std::string dispatch_id = params.value("dispatchId", "");
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    bool has_override = false;
    std::string sp;
    json cfg = load_repo_override(repo, has_override, sp);
    auto& st = states_[repo];
    if (!st.has_active_run) {
      st.has_active_run = true;
      st.run_id = "run_" + generate_uuid_v4().substr(0, 8);
      st.applied_revision = has_override ? cfg.value("revision", 1) : 0;
    }
    if (!dispatch_id.empty()) st.in_flight_dispatches.push_back(dispatch_id);
    st.last_baton = dispatch_id;
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::record_wave_drained(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    bool has_override = false;
    std::string sp;
    json cfg = load_repo_override(repo, has_override, sp);
    auto& st = states_[repo];
    st.in_flight_dispatches.clear();
    if (st.pending_hot_reload) {
      st.applied_revision = has_override ? cfg.value("revision", 1) : 0;
      st.pending_hot_reload = false;
    }
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::finish_dev_run(const json& params) {
  std::string repo = params.value("repoPath", "");
  if (!check_registered(repo)) {
    return json{{"error", {{"code", "unregistered_repo"}, {"message", "Unregistered repository: " + repo}}}};
  }
  json snap;
  {
    std::lock_guard<std::mutex> lk(mu_);
    auto& st = states_[repo];
    st.has_active_run = false;
    st.run_id.clear();
    st.in_flight_dispatches.clear();
    st.pending_hot_reload = false;
    st.last_baton = nullptr;
    snap = build_snapshot_locked(repo);
  }
  notify_repo(repo, snap);
  return snap;
}

json PersonalService::resolve_slot(const json& params) {
  std::string repo = params.value("repoPath", "");
  std::string slot_id = params.value("slotId", "");
  json snap = get_repo_snapshot(json{{"repoPath", repo}});
  for (const auto& s : snap["config"]["slots"]) {
    if (s.is_object() && s.value("id", "") == slot_id) {
      return json{{"found", true}, {"slot", s}, {"source", snap["effectiveRoster"]["source"]}};
    }
  }
  return json{{"found", false}, {"slot", nullptr}};
}

json PersonalService::get_leader_instructions(const json& params) {
  std::string repo = params.value("repoPath", "");
  json snap = get_repo_snapshot(json{{"repoPath", repo}});
  std::string out = "You are the Layer 1 Leader operating under Sunshine's strict two-layer topology.\n";
  out += "Delegate frontline tasks only to Layer 2 worker Agent Slots; workers cannot spawn nested agents or message siblings.\n\n";
  out += "Configured Agent Slots:\n";
  for (const auto& s : snap["config"]["slots"]) {
    if (!s.is_object()) continue;
    out += "- `" + s.value("id", "") + "` (" + s.value("role", "worker") + ", agent=" +
           s.value("agent", "codex") + ", name=" + s.value("name", "") + ")\n";
  }
  return json{{"instructions", out}, {"revision", snap["config"]["revision"]}};
}

uint64_t PersonalService::subscribe_repo_state(const std::string& repo_path,
                                               std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lk(mu_);
  uint64_t id = next_sub_++;
  subs_[id] = {repo_path, std::move(cb)};
  return id;
}

void PersonalService::unsubscribe_repo_state(uint64_t id) {
  std::lock_guard<std::mutex> lk(mu_);
  subs_.erase(id);
}

}  // namespace sunshine::orchestration
