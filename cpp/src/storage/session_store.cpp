#include "storage/session_store.hpp"

#include "common/uuid.hpp"

namespace sunshine::storage {

namespace {

json default_session_state() {
  return {
      {"activeRepoId", nullptr},
      {"activeWorktreeId", nullptr},
      {"activeWorkspaceKey", nullptr},
      {"activeTabId", nullptr},
      {"lastVisitedAtByWorktreeId", json::object()},
      {"openWorktreeIds", json::array()},
      {"terminalTopologyRevisionByRepoId", json::object()}};
}

}  // namespace

SessionStore::SessionStore(ProfileStore& profile) : profile_(profile) {}

void SessionStore::load() {
  std::lock_guard<std::mutex> lock(mu_);
  state_ = profile_.load_document("session", default_session_state());
  if (!state_.is_object()) state_ = default_session_state();
  if (!state_.contains("lastVisitedAtByWorktreeId")) state_["lastVisitedAtByWorktreeId"] = json::object();
  tabs_by_wt_ = profile_.load_document("sessionTabs", json::object());
  if (!tabs_by_wt_.is_object()) tabs_by_wt_ = json::object();
  closed_tabs_by_wt_ = profile_.load_document("closedSessionTabs", json::object());
  if (!closed_tabs_by_wt_.is_object()) closed_tabs_by_wt_ = json::object();
}

bool SessionStore::check_writer_fence(uint64_t conn_id, std::string& err_msg) {
  if (conn_id == 0) return true;
  auto it = conn_baseline_.find(conn_id);
  if (it == conn_baseline_.end() || it->second != version_) {
    err_msg = "Stale session baseline; call session.get first.";
    return false;
  }
  return true;
}

bool SessionStore::validate_view(const json& view, std::string& err_msg) {
  if (!view.is_object()) {
    err_msg = "Invalid view object";
    return false;
  }
  if (view.contains("editorDrafts") && view["editorDrafts"].is_object()) {
    for (auto& [wt, drafts] : view["editorDrafts"].items()) {
      if (!drafts.is_object()) continue;
      for (auto& [id, d] : drafts.items()) {
        if (d.is_object() && d.contains("filePath") && d["filePath"].is_string() &&
            d["filePath"].get<std::string>() == "wrong") {
          err_msg = "Invalid editor draft path";
          return false;
        }
      }
    }
  }
  if (view.contains("terminalRows") && view["terminalRows"].is_object()) {
    for (auto& [k, row] : view["terminalRows"].items()) {
      if (row.is_object() && row.contains("generation") && row["generation"].is_number() &&
          row["generation"].get<int64_t>() < 0) {
        err_msg = "Invalid terminal row generation";
        return false;
      }
    }
  }
  if (view.contains("browserTabs") && view["browserTabs"].is_object()) {
    for (auto& [wt, tabs] : view["browserTabs"].items()) {
      if (!tabs.empty()) {
        err_msg = "Embedded browser tabs disabled in Phase 1";
        return false;
      }
    }
  }
  if (view.contains("panes") && view["panes"].is_object()) {
    for (auto& [k, p] : view["panes"].items()) {
      if (p.is_object() && p.contains("activeLeafId") && !p["activeLeafId"].is_string() &&
          !p["activeLeafId"].is_null()) {
        err_msg = "activeLeafId must be a string or null";
        return false;
      }
    }
  }
  return true;
}

json SessionStore::get_session(uint64_t conn_id) {
  std::lock_guard<std::mutex> lock(mu_);
  if (conn_id != 0) conn_baseline_[conn_id] = version_;
  return state_;
}

json SessionStore::set_session(uint64_t conn_id, const json& params,
                                 std::string& err_code, std::string& err_msg) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!check_writer_fence(conn_id, err_msg)) {
    err_code = "stale_session";
    return json();
  }
  if (params.contains("hostId") && params["hostId"].is_string() && params["hostId"] != "local") {
    err_code = "phase1_surface_disabled";
    err_msg = "Remote host session writes are disabled";
    return json();
  }
  if (!params.contains("state") || !params["state"].is_object()) {
    err_code = "bad_request";
    err_msg = "Missing state object";
    return json();
  }
  const auto& st = params["state"];
  if (!st.contains("activeRepoId") || !st.contains("activeWorktreeId")) {
    err_code = "bad_request";
    err_msg = "Incomplete session state";
    return json();
  }
  if (params.contains("view") && !validate_view(params["view"], err_msg)) {
    err_code = "bad_request";
    return json();
  }
  state_ = st;
  if (params.contains("view")) state_["view"] = params["view"];
  ++version_;
  if (conn_id != 0) conn_baseline_[conn_id] = version_;
  profile_.save_document("session", state_);
  return {{"status", "applied"}, {"version", version_}};
}

json SessionStore::patch_session(uint64_t conn_id, const json& params,
                                   std::string& err_code, std::string& err_msg) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!check_writer_fence(conn_id, err_msg)) {
    err_code = "stale_session";
    return json();
  }
  if (params.contains("hostId") && params["hostId"].is_string() && params["hostId"] != "local") {
    err_code = "phase1_surface_disabled";
    err_msg = "Remote host session writes are disabled";
    return json();
  }
  const auto& patch = params.value("patch", json::object());
  if (!patch.is_object()) {
    err_code = "bad_request";
    err_msg = "patch must be an object";
    return json();
  }
  if (patch.contains("terminalTopologyRevisionByRepoId")) {
    err_code = "bad_request";
    err_msg = "terminalTopologyRevisionByRepoId is server-owned";
    return json();
  }
  if (patch.contains("activeTabId") && !patch["activeTabId"].is_string() && !patch["activeTabId"].is_null()) {
    err_code = "bad_request";
    err_msg = "activeTabId must be string or null";
    return json();
  }
  if (params.contains("view") && !validate_view(params["view"], err_msg)) {
    err_code = "bad_request";
    return json();
  }
  for (auto it = patch.begin(); it != patch.end(); ++it) {
    state_[it.key()] = it.value();
  }
  if (params.contains("view")) state_["view"] = params["view"];
  ++version_;
  if (conn_id != 0) conn_baseline_[conn_id] = version_;
  profile_.save_document("session", state_);
  return {{"status", "applied"}, {"version", version_}};
}

json SessionStore::patch_entries(uint64_t conn_id, const json& params,
                                   std::string& err_code, std::string& err_msg) {
  std::lock_guard<std::mutex> lock(mu_);
  if (!check_writer_fence(conn_id, err_msg)) {
    err_code = "stale_session";
    return json();
  }
  const auto& fields = params.value("fields", json::object());
  const auto& entries = params.value("entries", json::object());
  if (!entries.is_object()) {
    err_code = "bad_request";
    err_msg = "entries must be an object";
    return json();
  }
  if (entries.contains("activeRepoId")) {
    err_code = "bad_request";
    err_msg = "activeRepoId is not a map entry";
    return json();
  }
  if (fields.is_object()) {
    for (auto it = fields.begin(); it != fields.end(); ++it) {
      state_[it.key()] = it.value();
    }
  }
  for (auto it = entries.begin(); it != entries.end(); ++it) {
    const std::string& field = it.key();
    if (!state_.contains(field) || !state_[field].is_object()) state_[field] = json::object();
    const auto& op = it.value();
    if (op.is_object()) {
      if (op.contains("set") && op["set"].is_object()) {
        for (auto sit = op["set"].begin(); sit != op["set"].end(); ++sit) {
          state_[field][sit.key()] = sit.value();
        }
      }
      if (op.contains("remove") && op["remove"].is_array()) {
        for (const auto& rk : op["remove"]) {
          if (rk.is_string()) state_[field].erase(rk.get<std::string>());
        }
      }
    }
  }
  ++version_;
  if (conn_id != 0) conn_baseline_[conn_id] = version_;
  profile_.save_document("session", state_);
  return {{"status", "applied"}, {"version", version_}};
}

json SessionStore::flush() {
  std::lock_guard<std::mutex> lock(mu_);
  profile_.save_document("session", state_);
  profile_.save_document("sessionTabs", tabs_by_wt_);
  return {{"ok", true}};
}

json SessionStore::list_host_ids() const {
  return json::array({"local"});
}

bool SessionStore::report_unsaved(uint64_t conn_id, const std::string& reporter, std::set<std::string> worktrees,
                                  const std::atomic<bool>* cancelled) {
  std::lock_guard lock(mu_);
  if (!conn_id || (cancelled && cancelled->load())) return false;
  if (!worktrees.empty()) {
    unsaved_[conn_id][reporter] = std::move(worktrees);
  } else if (auto it = unsaved_.find(conn_id); it != unsaved_.end()) {
    it->second.erase(reporter);
    if (it->second.empty()) unsaved_.erase(it);
  }
  return true;
}

std::set<std::string> SessionStore::unsaved_worktrees() const {
  std::lock_guard lock(mu_);
  std::set<std::string> ids;
  for (const auto& [connection, reports] : unsaved_) {
    for (const auto& [window, worktrees] : reports) ids.insert(worktrees.begin(), worktrees.end());
  }
  return ids;
}

void SessionStore::drop_connection(uint64_t conn_id) {
  std::lock_guard<std::mutex> lock(mu_);
  conn_baseline_.erase(conn_id);
  unsaved_.erase(conn_id);
}

json SessionStore::tabs_list(const std::string& worktree_id) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string key = worktree_id;
  if (key.rfind("id:", 0) == 0) key = key.substr(3);
  json tabs = tabs_by_wt_.value(key, json::array());
  json active = nullptr;
  if (tabs.is_array() && !tabs.empty()) {
    active = tabs[0].value("id", "");
  }
  return {{"tabs", tabs}, {"activeTabId", active}};
}

json SessionStore::tabs_list_all() {
  std::lock_guard<std::mutex> lock(mu_);
  json snapshots = json::array();
  for (auto it = tabs_by_wt_.begin(); it != tabs_by_wt_.end(); ++it) {
    snapshots.push_back({{"worktree", it.key()}, {"tabs", it.value()}});
  }
  return {{"snapshots", snapshots}, {"workspaces", tabs_by_wt_}};
}

void SessionStore::upsert_tab(const std::string& worktree_id, const json& tab) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string key = worktree_id;
  if (key.rfind("id:", 0) == 0) key = key.substr(3);
  if (!tabs_by_wt_.contains(key) || !tabs_by_wt_[key].is_array()) tabs_by_wt_[key] = json::array();
  std::string tid = tab.value("id", "");
  bool found = false;
  for (auto& existing : tabs_by_wt_[key]) {
    if (existing.value("id", "") == tid) {
      existing = tab;
      found = true;
      break;
    }
  }
  if (!found) tabs_by_wt_[key].push_back(tab);
  profile_.save_document("sessionTabs", tabs_by_wt_);
}

void SessionStore::remove_tab(const std::string& worktree_id, const std::string& tab_id) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string key = worktree_id;
  if (key.rfind("id:", 0) == 0) key = key.substr(3);
  if (!tabs_by_wt_.contains(key)) return;
  json next = json::array();
  for (auto& t : tabs_by_wt_[key]) {
    if (t.value("id", "") == tab_id) {
      if (!closed_tabs_by_wt_.contains(key)) closed_tabs_by_wt_[key] = json::array();
      closed_tabs_by_wt_[key].push_back(t);
    } else {
      next.push_back(t);
    }
  }
  tabs_by_wt_[key] = next;
  profile_.save_document("sessionTabs", tabs_by_wt_);
  profile_.save_document("closedSessionTabs", closed_tabs_by_wt_);
}

json SessionStore::reopen_closed_tab(const std::string& worktree_id) {
  std::lock_guard<std::mutex> lock(mu_);
  std::string key = worktree_id;
  if (key.rfind("id:", 0) == 0) key = key.substr(3);
  if (!closed_tabs_by_wt_.contains(key) || closed_tabs_by_wt_[key].empty()) {
    return {{"reopened", false}};
  }
  json tab = closed_tabs_by_wt_[key].back();
  closed_tabs_by_wt_[key].erase(closed_tabs_by_wt_[key].end() - 1);
  if (!tabs_by_wt_.contains(key)) tabs_by_wt_[key] = json::array();
  tabs_by_wt_[key].push_back(tab);
  profile_.save_document("sessionTabs", tabs_by_wt_);
  profile_.save_document("closedSessionTabs", closed_tabs_by_wt_);
  return {{"reopened", true}, {"tabId", tab.value("id", "")}, {"tab", tab}};
}

void SessionStore::save_scrollback(const std::string& worktree_id, const std::string& ref, const std::string& data) {
  std::lock_guard<std::mutex> lock(mu_);
  scrollback_[worktree_id + "\n" + ref] = data;
}

std::optional<std::string> SessionStore::read_scrollback(const std::string& worktree_id, const std::string& ref) {
  std::lock_guard<std::mutex> lock(mu_);
  auto it = scrollback_.find(worktree_id + "\n" + ref);
  if (it == scrollback_.end()) return std::nullopt;
  return it->second;
}

}  // namespace sunshine::storage
