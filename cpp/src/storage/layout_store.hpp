#pragma once

#include "common/json_canon.hpp"
#include "storage/profile_store.hpp"

#include <functional>
#include <map>
#include <mutex>
#include <set>
#include <string>

namespace sunshine::storage {

class LayoutStore {
 public:
  using SpawnPaneFn = std::function<std::string(const std::string& ws_id,
                                                const std::string& tab_id,
                                                const std::string& leaf_id,
                                                const std::string& launch_agent)>;
  using ListLivePtysFn = std::function<std::set<std::string>()>;
  using StopPtyFn = std::function<void(const std::string& pty_id)>;

  explicit LayoutStore(ProfileStore& profile);
  void load();

  void set_pty_hooks(SpawnPaneFn spawn_fn, ListLivePtysFn list_fn, StopPtyFn stop_fn);
  void reconcile_live_ptys();
  void mark_stopped(const std::string& workspace, const std::set<std::string>& ids);

  json snapshot() const;
  json apply(const json& params, std::string& err_msg, const std::string& bound_pty = {});
  void report_view(const json& params, uint64_t conn_id = 0);
  void drop_view(uint64_t conn_id);
  bool hibernate_pane(const json& row, uint64_t conn_id, const std::function<bool()>& stop);
  json pane_resume(const std::string& workspace, const std::string& pane_key) const;

  uint64_t subscribe(std::function<void(const json&)> cb);
  void unsubscribe(uint64_t id);

 private:
  void ensure_workspace(const std::string& ws_id);
  void notify(const json& ev);

  ProfileStore& profile_;
  mutable std::mutex mu_;
  std::string epoch_;
  int64_t seq_ = 1;
  json layouts_;  // workspaceId -> PublishedWorkspaceLayout
  json reported_views_;
  json pane_resumes_ = json::object();
  std::mutex pane_lifecycle_mu_;
  SpawnPaneFn spawn_fn_;
  ListLivePtysFn list_fn_;
  StopPtyFn stop_fn_;
  std::map<uint64_t, std::function<void(const json&)>> subs_;
  uint64_t next_sub_ = 1;
};

}  // namespace sunshine::storage
