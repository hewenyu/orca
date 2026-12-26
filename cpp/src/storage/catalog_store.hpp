#pragma once

#include "common/json_canon.hpp"
#include "storage/profile_store.hpp"

#include <functional>
#include <map>
#include <mutex>
#include <optional>
#include <string>

namespace sunshine::storage {

class CatalogStore {
 public:
  explicit CatalogStore(ProfileStore& profile);
  void load();
  void ensure_default_home_workspace();

  // Repos
  json list_repos(bool include_hidden = false) const;
  std::optional<json> find_repo(const std::string& selector) const;
  json add_repo(const std::string& path, const std::string& kind, std::string& err_msg);
  json update_repo(const std::string& selector, const json& patch, std::string& err_msg);
  json remove_repo(const std::string& selector);
  json read_repo_hooks(const std::string& selector) const;
  json write_repo_hooks(const std::string& selector, const json& settings);
  json sparse_presets(const std::string& selector) const;
  json save_sparse_preset(const std::string& selector, const json& preset);
  json remove_sparse_preset(const std::string& selector, const std::string& id);

  // Projects, groups, host setups
  json list_projects() const;
  std::optional<std::string> find_project_id_for_repo(const std::string& repo_id) const;
  json update_project(const std::string& project_id, const json& patch, std::string& err_msg);
  json list_project_groups() const;
  json create_project_group(const json& params);
  json update_project_group(const json& params);
  json list_project_host_setups() const;
  json update_project_host_setup(const json& params);

  // Worktrees & lineage
  json list_worktrees(const std::string& repo_selector = "", bool include_archived = false) const;
  std::optional<json> find_worktree(const std::string& selector) const;
  std::optional<std::string> resolve_worktree_path(const std::string& selector) const;
  std::optional<std::string> resolve_repo_path(const std::string& selector) const;
  json create_worktree(const json& params, std::string& err_msg);
  json set_worktree(const json& params, std::string& err_msg);
  json remove_worktree(const std::string& selector, bool force, bool delete_branch, std::string& err_msg);
  json lineage_list() const;

  // Folder workspaces
  json list_folder_workspaces() const;
  json add_folder_workspace(const std::string& folder_path, const std::string& display_name = "");
  json update_folder_workspace(const json& params);
  json delete_folder_workspace(const std::string& id);

  // Cleanup
  json cleanup_report() const;
  json cleanup_remove_reviewed(const json& params, std::string& err_msg,
                               const std::function<bool(const std::string&)>& has_unsaved);

  bool is_registered_repo_path(const std::string& path) const;
  uint64_t subscribe(std::function<void(const json&)> cb);
  void unsubscribe(uint64_t id);

 private:
  void save_all();
  void notify_changed();
  std::string strip_id_prefix(const std::string& sel) const;

  ProfileStore& profile_;
  mutable std::mutex mu_;
  json repos_;
  json projects_;
  json project_groups_;
  json project_host_setups_;
  json worktrees_;
  json folder_workspaces_;
  json lineage_;
  int64_t revision_ = 1;
  std::map<uint64_t, std::function<void(const json&)>> subs_;
  uint64_t next_sub_ = 1;
};

}  // namespace sunshine::storage
