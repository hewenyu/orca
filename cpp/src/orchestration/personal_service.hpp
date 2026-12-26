#pragma once

#include "common/json_canon.hpp"
#include "storage/settings_store.hpp"

#include <functional>
#include <map>
#include <mutex>
#include <string>

namespace sunshine::orchestration {

class PersonalService {
 public:
  explicit PersonalService(storage::SettingsStore& settings);
  void set_repo_registered_check(std::function<bool(const std::string&)> fn) { is_registered_ = std::move(fn); }

  json get_repo_snapshot(const json& params);
  json init_repo_config(const json& params);
  json save_repo_config(const json& params);
  json get_effective_roster(const json& params);
  json set_mode(const json& params);
  json save_repo_slots(const json& params);
  json reset_repo_slots(const json& params);
  json start_dev_run(const json& params);
  json record_baton_dispatched(const json& params);
  json record_wave_drained(const json& params);
  json finish_dev_run(const json& params);
  json resolve_slot(const json& params);
  json get_leader_instructions(const json& params);

  uint64_t subscribe_repo_state(const std::string& repo_path,
                                std::function<void(const json&)> cb);
  void unsubscribe_repo_state(uint64_t id);

 private:
  struct RepoRuntimeState {
    std::string mode = "dev";  // "create" | "dev"
    bool has_active_run = false;
    std::string run_id;
    int applied_revision = 0;
    std::vector<std::string> in_flight_dispatches;
    bool pending_hot_reload = false;
    json last_baton = nullptr;
  };

  bool check_registered(const std::string& repo_path) const;
  json load_repo_override(const std::string& repo_path, bool& has_override, std::string& source_path) const;
  json build_snapshot_locked(const std::string& repo_path);
  void notify_repo(const std::string& repo_path, const json& snapshot);

  storage::SettingsStore& settings_;
  std::function<bool(const std::string&)> is_registered_;
  mutable std::mutex mu_;
  std::map<std::string, RepoRuntimeState> states_;
  std::map<uint64_t, std::pair<std::string, std::function<void(const json&)>>> subs_;
  uint64_t next_sub_ = 1;
};

}  // namespace sunshine::orchestration
