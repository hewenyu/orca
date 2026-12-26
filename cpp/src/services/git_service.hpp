#pragma once

#include "common/json_canon.hpp"

#include <map>
#include <memory>
#include <mutex>
#include <string>

namespace sunshine::services {

class GitService {
 public:
  json status(const json& params);
  json diff(const json& params);
  json log(const json& params);
  json branches(const json& params);
  json stage(const json& params);
  json unstage(const json& params);
  json discard(const json& params);
  json commit(const json& params);
  json checkout(const json& params);
  json fetch(const json& params);
  json pull(const json& params);
  json push(const json& params);
  json stash(const json& params);
  json rebase_state(const json& params);
  json continue_rebase(const json& params);
  json abort_rebase(const json& params);
  json resolve_conflict(const json& params);
  json worktree_list(const json& params);
  json worktree_create(const json& params);
  json worktree_remove(const json& params);
  json draft_commit_message(const json& params);

  json issue_command_read(const json& params);
  json issue_command_write(const json& params);

  json hosted_review_status(const json& params);
  json github_pr_checks(const json& params);
  json github_pr_create(const json& params);
  json gitlab_mr_list(const json& params);

 private:
  std::shared_ptr<std::mutex> worktree_mutex(const std::string& path);
  json run_git_json(const std::string& cwd, const std::vector<std::string>& args, int timeout_ms = 30000);
  json compute_rebase_state(const std::string& worktree_real);
  bool is_unmerged_path(const std::string& worktree_real, const std::string& rel_path);

  std::mutex mu_;
  std::map<std::string, std::shared_ptr<std::mutex>> wt_locks_;
};

}  // namespace sunshine::services
