#include "storage/catalog_store.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "common/uuid.hpp"
#include "crypto/crypto.hpp"

#include <unistd.h>

#include <algorithm>

namespace sunshine::storage {

CatalogStore::CatalogStore(ProfileStore& profile) : profile_(profile) {}

std::string CatalogStore::strip_id_prefix(const std::string& sel) const {
  return (sel.rfind("id:", 0) == 0) ? sel.substr(3) : sel;
}

void CatalogStore::load() {
  std::lock_guard<std::mutex> lock(mu_);
  repos_ = profile_.load_document("repos", json::array());
  projects_ = profile_.load_document("projects", json::array());
  project_groups_ = profile_.load_document("projectGroups", json::array());
  project_host_setups_ = profile_.load_document("projectHostSetups", json::array());
  worktrees_ = profile_.load_parts_document("worktreeMeta", 1);
  folder_workspaces_ = profile_.load_document("folderWorkspaces", json::array());
  lineage_ = profile_.load_parts_document("workspaceLineageByChildKey", 1);
  if (!repos_.is_array()) repos_ = json::array();
  if (!projects_.is_array()) projects_ = json::array();
  if (!project_groups_.is_array()) project_groups_ = json::array();
  if (!project_host_setups_.is_array()) project_host_setups_ = json::array();
  if (!worktrees_.is_object()) worktrees_ = json::object();
  if (!folder_workspaces_.is_array()) folder_workspaces_ = json::array();
  if (!lineage_.is_object()) lineage_ = json::object();
}

void CatalogStore::save_all() {
  profile_.save_document("repos", repos_);
  profile_.save_document("projects", projects_);
  profile_.save_document("projectGroups", project_groups_);
  profile_.save_document("projectHostSetups", project_host_setups_);
  profile_.save_parts_document("worktreeMeta", 1, worktrees_);
  profile_.save_document("folderWorkspaces", folder_workspaces_);
  profile_.save_parts_document("workspaceLineageByChildKey", 1, lineage_);
}

void CatalogStore::ensure_default_home_workspace() {
  std::string projects_dir = fs::default_projects_dir();
  std::string home_ws = fs::join_path(projects_dir, "Home");
  fs::ensure_dir(home_ws, 0755);
  std::lock_guard<std::mutex> lock(mu_);
  for (const auto& [_, wt] : worktrees_.items()) {
    if (wt.value("path", "") == home_ws) return;
  }
  std::string rid = "repo-home";
  std::string wtid = rid + "::" + home_ws;
  repos_.push_back({
      {"id", rid},
      {"path", home_ws},
      {"displayName", "My Workspace"},
      {"kind", "folder"},
      {"addedAt", now_epoch_ms()},
      {"hiddenAt", nullptr}});
  worktrees_[wtid] = {
      {"id", wtid},
      {"instanceId", generate_uuid_v4()},
      {"repoId", rid},
      {"path", home_ws},
      {"displayName", "My Workspace"},
      {"branch", ""},
      {"isMainWorktree", true},
      {"isArchived", false},
      {"isPinned", true},
      {"isUnread", false},
      {"comment", ""},
      {"lastActivityAt", now_epoch_ms()},
      {"diffComments", json::array()}};
  projects_.push_back({
      {"id", "project-home"},
      {"displayName", "My Workspace"},
      {"sourceRepoIds", json::array({rid})},
      {"members", json::array({rid})},
      {"config", json{{"envVars", json::object()}, {"secretDeclarations", json::array()}}}});
  save_all();
}

json CatalogStore::list_repos(bool include_hidden) const {
  std::lock_guard<std::mutex> lock(mu_);
  json arr = json::array();
  for (const auto& r : repos_) {
    if (!include_hidden && r.contains("hiddenAt") && !r["hiddenAt"].is_null()) continue;
    arr.push_back(r);
  }
  return {{"repos", arr}};
}

std::optional<json> CatalogStore::find_repo(const std::string& selector) const {
  std::string id = strip_id_prefix(selector);
  std::lock_guard<std::mutex> lock(mu_);
  for (const auto& r : repos_) {
    if (r.value("id", "") == id || r.value("path", "") == selector) return r;
  }
  return std::nullopt;
}

json CatalogStore::add_repo(const std::string& raw_path, const std::string& kind, std::string& err_msg) {
  std::string path = fs::realpath_safe(raw_path);
  if (!fs::is_directory(path)) {
    err_msg = "Repository directory does not exist: " + raw_path;
    return json();
  }
  std::string effective_kind = kind;
  if (effective_kind.empty()) {
    effective_kind = fs::path_exists(fs::join_path(path, ".git")) ? "git" : "folder";
  }
  json created_repo;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (const auto& r : repos_) {
      if (r.value("path", "") == path) return {{"repo", r}};
    }
    std::string rid = generate_uuid_v4();
    std::string name = fs::base_name(path);
    created_repo = {
        {"id", rid},
        {"path", path},
        {"displayName", name},
        {"kind", effective_kind},
        {"addedAt", now_epoch_ms()},
        {"hiddenAt", nullptr},
        {"symlinkPaths", json::array()},
        {"sparsePresets", json::array()}};
    repos_.push_back(created_repo);

    std::string branch;
    if (effective_kind == "git") {
      auto br = proc::run_sync("git", {"-C", path, "branch", "--show-current"});
      if (br.exit_code == 0) branch = trim(br.stdout_data);
    }
    std::string wtid = rid + "::" + path;
    worktrees_[wtid] = {
        {"id", wtid},
        {"instanceId", generate_uuid_v4()},
        {"repoId", rid},
        {"path", path},
        {"displayName", branch.empty() ? name : ""},
        {"branch", branch},
        {"isMainWorktree", true},
        {"isArchived", false},
        {"isPinned", false},
        {"lastActivityAt", now_epoch_ms()},
        {"diffComments", json::array()}};
    std::string pid = "proj-" + rid.substr(0, 8);
    projects_.push_back({
        {"id", pid},
        {"displayName", name},
        {"sourceRepoIds", json::array({rid})},
        {"members", json::array({rid})},
        {"config", json{{"envVars", json::object()}, {"secretDeclarations", json::array()}, {"secretConnectors", json::object()}}}});
    project_host_setups_.push_back({
        {"id", "setup-" + rid.substr(0, 8)},
        {"projectId", pid},
        {"repoId", rid},
        {"hostId", "local"},
        {"worktreeBasePath", "../projects"},
        {"trustedFolder", true}});
    save_all();
    ++revision_;
  }
  notify_changed();
  return {{"repo", created_repo}};
}

json CatalogStore::update_repo(const std::string& selector, const json& patch, std::string& err_msg) {
  std::string id = strip_id_prefix(selector);
  json updated;
  {
    std::lock_guard<std::mutex> lock(mu_);
    bool found = false;
    for (auto& r : repos_) {
      if (r.value("id", "") == id || r.value("path", "") == selector) {
        for (auto it = patch.begin(); it != patch.end(); ++it) {
          if (it.key() == "repo" || it.key() == "id") continue;
          if (it.value().is_null()) r.erase(it.key());
          else r[it.key()] = it.value();
        }
        updated = r;
        found = true;
        break;
      }
    }
    if (!found) {
      err_msg = "Repository not found";
      return json();
    }
    save_all();
    ++revision_;
  }
  notify_changed();
  return {{"repo", updated}};
}

json CatalogStore::remove_repo(const std::string& selector) {
  std::string id = strip_id_prefix(selector);
  {
    std::lock_guard<std::mutex> lock(mu_);
    json next = json::array();
    std::string removed_id;
    for (const auto& r : repos_) {
      if (r.value("id", "") == id || r.value("path", "") == selector) {
        removed_id = r.value("id", "");
        continue;
      }
      next.push_back(r);
    }
    repos_ = next;
    if (!removed_id.empty()) {
      for (auto it = worktrees_.begin(); it != worktrees_.end();) {
        if (it.value().value("repoId", "") == removed_id) it = worktrees_.erase(it);
        else ++it;
      }
    }
    save_all();
    ++revision_;
  }
  notify_changed();
  return {{"ok", true}};
}

json CatalogStore::read_repo_hooks(const std::string& selector) const {
  auto repo = find_repo(selector);
  if (!repo) return {{"hooks", json::object()}};
  std::string rpath = repo->value("path", "");
  auto raw = fs::read_file(fs::join_path(rpath, brand::kRepoHooksFile));
  if (!raw) raw = fs::read_file(fs::join_path(rpath, brand::kLegacyRepoHooksFile));
  json settings = repo->value("hookSettings", json::object());
  return {{"hooks", settings}, {"yamlContent", raw.value_or("")}, {"digest", crypto::sha256_hex(raw.value_or(""))}};
}

json CatalogStore::write_repo_hooks(const std::string& selector, const json& settings) {
  std::string err;
  return update_repo(selector, {{"hookSettings", settings}}, err);
}

json CatalogStore::sparse_presets(const std::string& selector) const {
  auto repo = find_repo(selector);
  return {{"presets", repo ? repo->value("sparsePresets", json::array()) : json::array()}};
}

json CatalogStore::save_sparse_preset(const std::string& selector, const json& preset) {
  auto repo = find_repo(selector);
  if (!repo) return {{"presets", json::array()}};
  json presets = repo->value("sparsePresets", json::array());
  presets.push_back(preset);
  std::string err;
  update_repo(selector, {{"sparsePresets", presets}}, err);
  return {{"presets", presets}};
}

json CatalogStore::remove_sparse_preset(const std::string& selector, const std::string& id) {
  auto repo = find_repo(selector);
  if (!repo) return {{"presets", json::array()}};
  json next = json::array();
  for (const auto& p : repo->value("sparsePresets", json::array())) {
    if (p.value("id", "") != id) next.push_back(p);
  }
  std::string err;
  update_repo(selector, {{"sparsePresets", next}}, err);
  return {{"presets", next}};
}

json CatalogStore::list_projects() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"projects", projects_}};
}

std::optional<std::string> CatalogStore::find_project_id_for_repo(const std::string& repo_id) const {
  std::lock_guard<std::mutex> lock(mu_);
  for (const auto& p : projects_) {
    for (const auto& rid : p.value("sourceRepoIds", json::array())) {
      if (rid.is_string() && rid.get<std::string>() == repo_id) return p.value("id", "");
    }
  }
  return std::nullopt;
}

json CatalogStore::update_project(const std::string& project_id, const json& patch, std::string& err_msg) {
  json updated;
  {
    std::lock_guard<std::mutex> lock(mu_);
    bool found = false;
    for (auto& p : projects_) {
      if (p.value("id", "") == project_id) {
        for (auto it = patch.begin(); it != patch.end(); ++it) {
          if (it.key() == "projectId" || it.key() == "id") continue;
          p[it.key()] = it.value();
        }
        updated = p;
        found = true;
        break;
      }
    }
    if (!found) {
      err_msg = "Project not found";
      return json();
    }
    save_all();
  }
  notify_changed();
  return {{"project", updated}};
}

json CatalogStore::list_project_groups() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"groups", project_groups_}};
}

json CatalogStore::create_project_group(const json& params) {
  std::lock_guard<std::mutex> lock(mu_);
  json g = params;
  if (!g.contains("id")) g["id"] = "grp-" + generate_uuid_v4().substr(0, 8);
  project_groups_.push_back(g);
  save_all();
  return {{"group", g}};
}

json CatalogStore::update_project_group(const json& params) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string gid = params.value("id", "");
  for (auto& g : project_groups_) {
    if (g.value("id", "") == gid) {
      for (auto it = params.begin(); it != params.end(); ++it) g[it.key()] = it.value();
      save_all();
      return {{"group", g}};
    }
  }
  return {{"group", json(nullptr)}};
}

json CatalogStore::list_project_host_setups() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"setups", project_host_setups_}};
}

json CatalogStore::update_project_host_setup(const json& params) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string sid = params.value("id", "");
  std::string pid = params.value("projectId", "");
  for (auto& s : project_host_setups_) {
    if ((!sid.empty() && s.value("id", "") == sid) || (!pid.empty() && s.value("projectId", "") == pid)) {
      for (auto it = params.begin(); it != params.end(); ++it) s[it.key()] = it.value();
      save_all();
      return {{"setup", s}};
    }
  }
  return {{"setup", json(nullptr)}};
}

json CatalogStore::list_worktrees(const std::string& repo_selector, bool include_archived) const {
  std::string rid = strip_id_prefix(repo_selector);
  std::lock_guard<std::mutex> lock(mu_);
  json arr = json::array();
  for (const auto& [_, wt] : worktrees_.items()) {
    if (!include_archived && wt.value("isArchived", false)) continue;
    if (!rid.empty() && wt.value("repoId", "") != rid) continue;
    arr.push_back(wt);
  }
  return {{"worktrees", arr}};
}

std::optional<json> CatalogStore::find_worktree(const std::string& selector) const {
  std::string id = strip_id_prefix(selector);
  std::lock_guard<std::mutex> lock(mu_);
  if (worktrees_.contains(id)) return worktrees_[id];
  for (const auto& [_, wt] : worktrees_.items()) {
    if (wt.value("id", "") == id || wt.value("path", "") == selector || wt.value("displayName", "") == selector) {
      return wt;
    }
  }
  return std::nullopt;
}

std::optional<std::string> CatalogStore::resolve_worktree_path(const std::string& selector) const {
  if (auto wt = find_worktree(selector)) return wt->value("path", "");
  std::string id = strip_id_prefix(selector);
  if (id.rfind("folder:", 0) == 0) id = id.substr(7);
  std::lock_guard<std::mutex> lock(mu_);
  for (const auto& fw : folder_workspaces_) {
    if (fw.value("id", "") == id || fw.value("folderPath", "") == selector) {
      return fw.value("folderPath", "");
    }
  }
  return std::nullopt;
}

std::optional<std::string> CatalogStore::resolve_repo_path(const std::string& selector) const {
  if (auto r = find_repo(selector)) return r->value("path", "");
  return std::nullopt;
}

json CatalogStore::create_worktree(const json& params, std::string& err_msg) {
  std::string repo_sel = params.value("repo", "");
  auto repo = find_repo(repo_sel);
  if (!repo) {
    err_msg = "Repository not found: " + repo_sel;
    return json();
  }
  std::string rpath = repo->value("path", "");
  std::string rid = repo->value("id", "");
  std::string name = params.value("name", "wt-" + generate_uuid_v4().substr(0, 6));
  std::string branch = params.value("branch", name);
  std::string base_ref = params.value("baseBranch", params.value("baseRef", "HEAD"));
  std::string wt_parent = fs::join_path(fs::parent_dir(rpath), fs::base_name(rpath) + "-worktrees");
  fs::ensure_dir(wt_parent, 0755);
  std::string wt_path = fs::join_path(wt_parent, name);

  auto res = proc::run_sync("git", {"-C", rpath, "worktree", "add", "-b", branch, wt_path, base_ref});
  if (res.exit_code != 0) {
    res = proc::run_sync("git", {"-C", rpath, "worktree", "add", wt_path, branch});
  }
  if (res.exit_code != 0) {
    err_msg = "git worktree add failed: " + res.stderr_data;
    return json();
  }
  wt_path = fs::realpath_safe(wt_path);
  // Sparse checkout if requested.
  if (params.contains("sparsePaths") && params["sparsePaths"].is_array() && !params["sparsePaths"].empty()) {
    std::vector<std::string> sp_args = {"-C", wt_path, "sparse-checkout", "set"};
    for (const auto& sp : params["sparsePaths"]) {
      if (sp.is_string()) sp_args.push_back(sp.get<std::string>());
    }
    proc::run_sync("git", sp_args);
  }
  // Symlink configured shared paths (e.g. node_modules).
  for (const auto& sym : repo->value("symlinkPaths", json::array())) {
    if (!sym.is_string()) continue;
    std::string src = fs::join_path(rpath, sym.get<std::string>());
    std::string dst = fs::join_path(wt_path, sym.get<std::string>());
    if (fs::path_exists(src) && !fs::path_exists(dst)) {
      symlink(src.c_str(), dst.c_str());
    }
  }

  std::string wtid = rid + "::" + wt_path;
  json wt = {
      {"id", wtid},
      {"instanceId", generate_uuid_v4()},
      {"repoId", rid},
      {"path", wt_path},
      {"displayName", params.value("displayName", name)},
      {"branch", branch},
      {"isMainWorktree", false},
      {"isArchived", false},
      {"isPinned", false},
      {"lastActivityAt", now_epoch_ms()},
      {"diffComments", json::array()}};
  {
    std::lock_guard<std::mutex> lock(mu_);
    worktrees_[wtid] = wt;
    save_all();
    ++revision_;
  }
  notify_changed();
  return {{"worktree", wt}};
}

json CatalogStore::set_worktree(const json& params, std::string& err_msg) {
  std::string sel = params.value("worktree", "");
  std::string id = strip_id_prefix(sel);
  json updated;
  {
    std::lock_guard<std::mutex> lock(mu_);
    std::string key;
    if (worktrees_.contains(id)) key = id;
    else {
      for (const auto& [k, wt] : worktrees_.items()) {
        if (wt.value("id", "") == id || wt.value("path", "") == sel) {
          key = k;
          break;
        }
      }
    }
    if (key.empty()) {
      err_msg = "Worktree not found";
      return json();
    }
    auto& wt = worktrees_[key];
    // Instance guard for mobile review notes.
    if (params.contains("mobileDiffReviewInstanceId") && !params["mobileDiffReviewInstanceId"].is_null()) {
      std::string exp_inst = params["mobileDiffReviewInstanceId"].get<std::string>();
      if (wt.value("instanceId", "") != exp_inst) {
        err_msg = "Workspace instance changed; reload before saving review notes.";
        return json();
      }
    }
    // Conditional delete guard: preserve newer edit if body/updatedAt changed.
    if (params.contains("removeDiffCommentIfUnchanged") && params["removeDiffCommentIfUnchanged"].is_object()) {
      const auto& expected = params["removeDiffCommentIfUnchanged"];
      std::string cid = expected.value("id", "");
      json next = json::array();
      for (const auto& c : wt.value("diffComments", json::array())) {
        if (c.value("id", "") == cid) {
          if (c.value("body", "") == expected.value("body", "") &&
              c.value("updatedAt", int64_t(0)) == expected.value("updatedAt", int64_t(0))) {
            continue;  // Unchanged -> delete
          }
          // Newer revision -> preserve!
        }
        next.push_back(c);
      }
      wt["diffComments"] = next;
    } else if (params.contains("diffComments") && params["diffComments"].is_array()) {
      wt["diffComments"] = params["diffComments"];
    }
    for (const char* field : {"displayName", "isPinned", "isArchived", "comment", "mobileDiffReview", "issue", "pr", "workspaceStatus"}) {
      if (params.contains(field)) wt[field] = params[field];
    }
    wt["lastActivityAt"] = now_epoch_ms();
    updated = wt;
    save_all();
    ++revision_;
  }
  notify_changed();
  return {{"worktree", updated}};
}

json CatalogStore::remove_worktree(const std::string& selector, bool force, bool delete_branch, std::string& err_msg) {
  auto wt = find_worktree(selector);
  if (!wt) {
    err_msg = "Worktree not found";
    return json();
  }
  std::string rid = wt->value("repoId", "");
  std::string wpath = wt->value("path", "");
  std::string branch = wt->value("branch", "");
  std::string wtid = wt->value("id", "");
  auto repo = find_repo(rid);
  if (repo && fs::path_exists(wpath) && !wt->value("isMainWorktree", false)) {
    std::vector<std::string> args = {"-C", repo->value("path", ""), "worktree", "remove"};
    if (force) args.push_back("--force");
    args.push_back(wpath);
    auto r = proc::run_sync("git", args);
    if (r.exit_code != 0) {
      err_msg = "git worktree remove failed: " + r.stderr_data;
      return json();
    }
    if (delete_branch && !branch.empty()) {
      proc::run_sync("git", {"-C", repo->value("path", ""), "branch", force ? "-D" : "-d", branch});
    }
  }
  {
    std::lock_guard<std::mutex> lock(mu_);
    worktrees_.erase(wtid);
    save_all();
    ++revision_;
  }
  notify_changed();
  return {{"removed", true}};
}

json CatalogStore::lineage_list() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"workspaceLineage", lineage_}, {"lineages", lineage_}};
}

json CatalogStore::list_folder_workspaces() const {
  std::lock_guard<std::mutex> lock(mu_);
  return {{"folderWorkspaces", folder_workspaces_}};
}

json CatalogStore::add_folder_workspace(const std::string& folder_path, const std::string& display_name) {
  std::string real = fs::realpath_safe(folder_path);
  json fw = {
      {"id", generate_uuid_v4()},
      {"folderPath", real},
      {"displayName", display_name.empty() ? fs::base_name(real) : display_name},
      {"isPinned", false},
      {"lastActivityAt", now_epoch_ms()}};
  {
    std::lock_guard<std::mutex> lock(mu_);
    folder_workspaces_.push_back(fw);
    save_all();
  }
  notify_changed();
  return {{"folderWorkspace", fw}};
}

json CatalogStore::update_folder_workspace(const json& params) {
  std::string id = params.value("id", "");
  json updated;
  {
    std::lock_guard<std::mutex> lock(mu_);
    for (auto& fw : folder_workspaces_) {
      if (fw.value("id", "") == id) {
        for (auto it = params.begin(); it != params.end(); ++it) fw[it.key()] = it.value();
        updated = fw;
        save_all();
        break;
      }
    }
  }
  notify_changed();
  return {{"folderWorkspace", updated}};
}

json CatalogStore::delete_folder_workspace(const std::string& id) {
  {
    std::lock_guard<std::mutex> lock(mu_);
    json next = json::array();
    for (const auto& fw : folder_workspaces_) {
      if (fw.value("id", "") != id) next.push_back(fw);
    }
    folder_workspaces_ = next;
    save_all();
  }
  notify_changed();
  return {{"deleted", true}};
}

json CatalogStore::cleanup_report() const {
  std::lock_guard<std::mutex> lock(mu_);
  json candidates = json::array();
  for (const auto& [_, wt] : worktrees_.items()) {
    if (wt.value("isMainWorktree", false) || wt.value("isPinned", false)) continue;
    std::string p = wt.value("path", "");
    if (!fs::is_directory(p)) continue;
    auto st = proc::run_sync("git", {"-C", p, "status", "--porcelain"});
    bool dirty = st.exit_code == 0 && !trim(st.stdout_data).empty();
    auto rev = fs::file_revision(p).value_or("");
    candidates.push_back({
        {"worktreeId", wt.value("id", "")},
        {"instanceId", wt.value("instanceId", "")},
        {"branch", wt.value("branch", "")},
        {"path", p},
        {"dirty", dirty},
        {"fingerprint", rev}});
  }
  return {{"candidates", candidates}};
}

json CatalogStore::cleanup_remove_reviewed(const json& params, std::string& err_msg,
                                            const std::function<bool(const std::string&)>& has_unsaved) {
  std::string wtid = params.value("worktreeId", "");
  std::string exp_inst = params.value("instanceId", "");
  std::string exp_fp = params.value("fingerprint", "");
  auto wt = find_worktree(wtid);
  if (!wt) {
    err_msg = "Worktree not found";
    return json();
  }
  const auto id = wt->at("id").get<std::string>();
  auto protected_now = [&] {
    if (!has_unsaved(id)) return false;
    err_msg = "Another window has unsaved work or a chat draft in this workspace.";
    return true;
  };
  if (protected_now()) return json();
  if (!exp_inst.empty() && wt->value("instanceId", "") != exp_inst) {
    err_msg = "Worktree instance changed since review";
    return json();
  }
  std::string p = wt->value("path", "");
  auto st = proc::run_sync("git", {"-C", p, "status", "--porcelain"});
  if (st.exit_code == 0 && !trim(st.stdout_data).empty()) {
    err_msg = "Worktree has uncommitted changes; refusing cleanup";
    return json();
  }
  if (!exp_fp.empty() && fs::file_revision(p).value_or("") != exp_fp) {
    err_msg = "Worktree contents changed since review";
    return json();
  }
  // Keep branch intact on reviewed cleanup.
  if (protected_now()) return json();
  return remove_worktree(id, false, false, err_msg);
}

bool CatalogStore::is_registered_repo_path(const std::string& raw_path) const {
  std::string real = fs::realpath_safe(raw_path);
  std::lock_guard<std::mutex> lock(mu_);
  for (const auto& r : repos_) {
    if (r.value("path", "") == real || r.value("path", "") == raw_path) return true;
  }
  return false;
}

uint64_t CatalogStore::subscribe(std::function<void(const json&)> cb) {
  std::lock_guard<std::mutex> lock(mu_);
  uint64_t id = next_sub_++;
  subs_[id] = std::move(cb);
  return id;
}

void CatalogStore::unsubscribe(uint64_t id) {
  std::lock_guard<std::mutex> lock(mu_);
  subs_.erase(id);
}

void CatalogStore::notify_changed() {
  std::vector<std::function<void(const json&)>> cbs;
  json ev;
  {
    std::lock_guard<std::mutex> lock(mu_);
    ev = {{"type", "changed"}, {"revision", revision_}};
    for (auto& [_, cb] : subs_) cbs.push_back(cb);
  }
  for (auto& cb : cbs) cb(ev);
}

}  // namespace sunshine::storage
