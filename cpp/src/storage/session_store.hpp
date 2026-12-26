#pragma once

#include "common/json_canon.hpp"
#include "storage/profile_store.hpp"

#include <atomic>
#include <cstdint>
#include <map>
#include <mutex>
#include <set>
#include <string>

namespace sunshine::storage {

class SessionStore {
 public:
  explicit SessionStore(ProfileStore& profile);
  void load();

  json get_session(uint64_t conn_id);
  json set_session(uint64_t conn_id, const json& params, std::string& err_code, std::string& err_msg);
  json patch_session(uint64_t conn_id, const json& params, std::string& err_code, std::string& err_msg);
  json patch_entries(uint64_t conn_id, const json& params, std::string& err_code, std::string& err_msg);
  json flush();
  json list_host_ids() const;
  bool report_unsaved(uint64_t conn_id, const std::string& reporter, std::set<std::string> worktrees,
                      const std::atomic<bool>* cancelled);
  std::set<std::string> unsaved_worktrees() const;
  void drop_connection(uint64_t conn_id);

  // Tab management
  json tabs_list(const std::string& worktree_id);
  json tabs_list_all();
  void upsert_tab(const std::string& worktree_id, const json& tab);
  void remove_tab(const std::string& worktree_id, const std::string& tab_id);
  json reopen_closed_tab(const std::string& worktree_id);

  // Scrollback persistence fallback
  void save_scrollback(const std::string& worktree_id, const std::string& ref, const std::string& data);
  std::optional<std::string> read_scrollback(const std::string& worktree_id, const std::string& ref);

 private:
  bool validate_view(const json& view, std::string& err_msg);
  bool check_writer_fence(uint64_t conn_id, std::string& err_msg);

  ProfileStore& profile_;
  mutable std::mutex mu_;
  json state_;
  json tabs_by_wt_;
  json closed_tabs_by_wt_;
  uint64_t version_ = 1;
  std::map<uint64_t, uint64_t> conn_baseline_;
  std::map<uint64_t, std::map<std::string, std::set<std::string>>> unsaved_;
  std::map<std::string, std::string> scrollback_;
};

}  // namespace sunshine::storage
