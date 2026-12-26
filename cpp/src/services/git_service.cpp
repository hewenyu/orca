#include "services/git_service.hpp"

#include "common/brand.hpp"
#include "common/fs_atomic.hpp"
#include "common/process.hpp"
#include "crypto/crypto.hpp"

#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <sstream>

namespace sunshine::services {
namespace {

std::string pick_wt(const json& params) {
  for (const char* k : {"worktreePath", "repoPath", "cwd", "rootPath", "path"}) {
    if (params.contains(k) && params[k].is_string() && !params[k].get<std::string>().empty()) {
      return params[k].get<std::string>();
    }
  }
  return "";
}

std::string git_bin() {
  static std::string cached;
  if (cached.empty()) {
    cached = proc::find_executable_in_path("git", {"/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"});
    if (cached.empty()) cached = "git";
  }
  return cached;
}

std::string gh_bin() {
  return proc::find_executable_in_path("gh", {"/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"});
}

std::string glab_bin() {
  return proc::find_executable_in_path("glab", {"/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"});
}

std::string resolve_git_dir(const std::string& worktree_real) {
  auto r = proc::run_sync(git_bin(), {"rev-parse", "--git-dir"}, {.cwd = worktree_real, .timeout_ms = 5000});
  if (r.exit_code != 0) return "";
  std::string gd = trim(r.stdout_data);
  if (gd.empty()) return "";
  if (gd[0] != '/') gd = fs::join_path(worktree_real, gd);
  return fs::realpath_safe(gd);
}

std::string make_stop_token(const std::string& head,
                            const std::string& step,
                            const std::string& rebase_dir,
                            const std::string& onto,
                            const std::string& orig_head) {
  struct stat st {};
  std::string ino = "0";
  if (::stat(rebase_dir.c_str(), &st) == 0) {
    ino = std::to_string(static_cast<unsigned long long>(st.st_ino));
  }
  json tok{
      {"head", head},
      {"step", step},
      {"identity", ino + ":" + onto + ":" + orig_head},
  };
  return crypto::sha256_hex(canonical_json(tok));
}

bool is_path_tracked_by_git(const std::string& wt, const std::string& rel) {
  auto r = proc::run_sync(git_bin(), {"ls-files", "--error-unmatch", "--", rel}, {.cwd = wt, .timeout_ms = 5000});
  return r.exit_code == 0;
}

std::vector<std::string> split_nul(const std::string& s) {
  std::vector<std::string> out;
  size_t start = 0;
  while (start < s.size()) {
    auto nul = s.find('\0', start);
    if (nul == std::string::npos) {
      out.push_back(s.substr(start));
      break;
    }
    out.push_back(s.substr(start, nul - start));
    start = nul + 1;
  }
  return out;
}

}  // namespace

std::shared_ptr<std::mutex> GitService::worktree_mutex(const std::string& path) {
  std::string key = fs::realpath_safe(path);
  if (key.empty()) key = path;
  std::lock_guard<std::mutex> lk(mu_);
  auto& slot = wt_locks_[key];
  if (!slot) slot = std::make_shared<std::mutex>();
  return slot;
}

json GitService::run_git_json(const std::string& cwd, const std::vector<std::string>& args, int timeout_ms) {
  proc::ExecOptions opts;
  opts.cwd = cwd;
  opts.timeout_ms = timeout_ms;
  opts.env_override["GIT_TERMINAL_PROMPT"] = "0";
  auto res = proc::run_sync(git_bin(), args, opts);
  if (res.exit_code != 0) {
    return json{
        {"ok", false},
        {"exitCode", res.exit_code},
        {"error", {{"code", "git_error"}, {"message", trim(res.stderr_data.empty() ? res.stdout_data : res.stderr_data)}}},
    };
  }
  return json{{"ok", true}, {"stdout", res.stdout_data}, {"stderr", res.stderr_data}};
}

json GitService::status(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"error", {{"code", "invalid_worktree"}, {"message", "Worktree path missing"}}}};
  proc::ExecOptions opts;
  opts.cwd = wt;
  opts.timeout_ms = 15000;
  opts.env_override["GIT_TERMINAL_PROMPT"] = "0";
  auto res = proc::run_sync(git_bin(), {"status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all"}, opts);
  if (res.exit_code != 0) {
    return json{{"isGitRepo", false}, {"error", {{"code", "not_git_repo"}, {"message", trim(res.stderr_data)}}}};
  }

  std::string branch;
  std::string oid;
  std::string upstream;
  int ahead = 0;
  int behind = 0;
  json entries = json::array();
  json conflicts = json::array();

  auto recs = split_nul(res.stdout_data);
  for (size_t i = 0; i < recs.size(); ++i) {
    const std::string& r = recs[i];
    if (r.empty()) continue;
    if (r.rfind("# branch.oid ", 0) == 0) {
      oid = r.substr(13);
    } else if (r.rfind("# branch.head ", 0) == 0) {
      branch = r.substr(14);
    } else if (r.rfind("# branch.upstream ", 0) == 0) {
      upstream = r.substr(18);
    } else if (r.rfind("# branch.ab ", 0) == 0) {
      std::istringstream iss(r.substr(12));
      std::string a, b;
      if (iss >> a >> b) {
        if (!a.empty()) ahead = std::abs(std::stoi(a));
        if (!b.empty()) behind = std::abs(std::stoi(b));
      }
    } else if (r[0] == '1' && r.size() > 2) {
      std::istringstream iss(r);
      std::string kind, xy, sub, mh, mi, mw, hh, hi;
      iss >> kind >> xy >> sub >> mh >> mi >> mw >> hh >> hi;
      std::string path = r.substr(static_cast<size_t>(iss.tellg()) + 1);
      entries.push_back(json{{"kind", "changed"}, {"xy", xy}, {"path", path}, {"staged", xy[0] != '.'}, {"unstaged", xy[1] != '.'}});
    } else if (r[0] == '2' && r.size() > 2) {
      std::istringstream iss(r);
      std::string kind, xy, sub, mh, mi, mw, hh, hi, xscore;
      iss >> kind >> xy >> sub >> mh >> mi >> mw >> hh >> hi >> xscore;
      std::string path = r.substr(static_cast<size_t>(iss.tellg()) + 1);
      std::string orig_path = (i + 1 < recs.size()) ? recs[++i] : "";
      entries.push_back(json{{"kind", "renamed"}, {"xy", xy}, {"path", path}, {"origPath", orig_path}, {"staged", xy[0] != '.'}, {"unstaged", xy[1] != '.'}});
    } else if (r[0] == 'u' && r.size() > 2) {
      std::istringstream iss(r);
      std::string kind, xy, sub, m1, m2, m3, mw, h1, h2, h3;
      iss >> kind >> xy >> sub >> m1 >> m2 >> m3 >> mw >> h1 >> h2 >> h3;
      std::string path = r.substr(static_cast<size_t>(iss.tellg()) + 1);
      entries.push_back(json{{"kind", "unmerged"}, {"xy", xy}, {"path", path}, {"conflicted", true}});
      conflicts.push_back(path);
    } else if (r[0] == '?' && r.size() > 2) {
      entries.push_back(json{{"kind", "untracked"}, {"xy", "??"}, {"path", r.substr(2)}, {"staged", false}, {"unstaged", true}});
    }
  }

  return json{
      {"isGitRepo", true},
      {"worktreePath", wt},
      {"branch", branch},
      {"oid", oid},
      {"upstream", upstream},
      {"ahead", ahead},
      {"behind", behind},
      {"entries", entries},
      {"conflicts", conflicts},
      {"rebase", compute_rebase_state(wt)},
  };
}

json GitService::diff(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"error", {{"code", "invalid_worktree"}, {"message", "Missing worktree"}}}};
  bool staged = params.value("staged", false);
  std::string path = params.value("path", "");
  std::string base = params.value("base", "");
  std::vector<std::string> args = {"diff", "--no-color"};
  if (staged) args.push_back("--cached");
  if (!base.empty()) args.push_back(base);
  if (!path.empty()) {
    args.push_back("--");
    args.push_back(path);
  }
  auto r = run_git_json(wt, args, 20000);
  if (!r.value("ok", false)) return r;
  return json{{"diff", r.value("stdout", "")}};
}

json GitService::log(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"error", {{"code", "invalid_worktree"}, {"message", "Missing worktree"}}}};
  int limit = std::clamp(params.value("limit", 30), 1, 500);
  auto r = run_git_json(wt, {"log", "-n", std::to_string(limit), "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s%x1e"});
  if (!r.value("ok", false)) return r;
  json commits = json::array();
  std::istringstream iss(r.value("stdout", ""));
  std::string rec;
  while (std::getline(iss, rec, '\x1e')) {
    rec = trim(rec);
    if (rec.empty()) continue;
    std::vector<std::string> parts;
    std::istringstream rs(rec);
    std::string field;
    while (std::getline(rs, field, '\x1f')) parts.push_back(field);
    if (parts.size() >= 6) {
      int64_t ts = 0;
      try {
        ts = std::stoll(parts[4]) * 1000LL;
      } catch (...) {
      }
      commits.push_back(json{
          {"hash", parts[0]},
          {"shortHash", parts[1]},
          {"authorName", parts[2]},
          {"authorEmail", parts[3]},
          {"timestampMs", ts},
          {"subject", parts[5]},
      });
    }
  }
  return json{{"commits", commits}};
}

json GitService::branches(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"error", {{"code", "invalid_worktree"}, {"message", "Missing worktree"}}}};
  auto r = run_git_json(wt, {"for-each-ref", "--format=%(refname:short)%x1f%(HEAD)%x1f%(objectname:short)%x1f%(upstream:short)", "refs/heads", "refs/remotes"});
  if (!r.value("ok", false)) return r;
  json branches = json::array();
  std::istringstream iss(r.value("stdout", ""));
  std::string line;
  while (std::getline(iss, line)) {
    if (line.empty()) continue;
    std::vector<std::string> p;
    std::istringstream ls(line);
    std::string f;
    while (std::getline(ls, f, '\x1f')) p.push_back(f);
    if (p.size() >= 3) {
      branches.push_back(json{
          {"name", p[0]},
          {"current", p[1] == "*"},
          {"oid", p[2]},
          {"upstream", p.size() >= 4 ? p[3] : ""},
      });
    }
  }
  return json{{"branches", branches}};
}

json GitService::stage(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::vector<std::string> args = {"add"};
  if (params.value("all", false)) {
    args.push_back("-A");
  } else if (params.contains("paths") && params["paths"].is_array() && !params["paths"].empty()) {
    args.push_back("--");
    for (const auto& p : params["paths"]) {
      if (p.is_string()) args.push_back(p.get<std::string>());
    }
  } else {
    args.push_back("-A");
  }
  return run_git_json(wt, args);
}

json GitService::unstage(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::vector<std::string> args = {"reset", "HEAD"};
  if (params.contains("paths") && params["paths"].is_array() && !params["paths"].empty()) {
    args.push_back("--");
    for (const auto& p : params["paths"]) {
      if (p.is_string()) args.push_back(p.get<std::string>());
    }
  }
  return run_git_json(wt, args);
}

json GitService::discard(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  if (params.contains("paths") && params["paths"].is_array()) {
    std::vector<std::string> tracked;
    for (const auto& pv : params["paths"]) {
      if (!pv.is_string()) continue;
      std::string rel = pv.get<std::string>();
      if (is_path_tracked_by_git(wt, rel)) {
        tracked.push_back(rel);
      } else {
        auto abs = fs::resolve_confined_path(wt, rel, false, false, false);
        if (abs && *abs != wt) ::unlink(abs->c_str());
      }
    }
    if (!tracked.empty()) {
      std::vector<std::string> args = {"checkout", "--"};
      for (const auto& t : tracked) args.push_back(t);
      return run_git_json(wt, args);
    }
    return json{{"ok", true}};
  }
  return run_git_json(wt, {"checkout", "--", "."});
}

json GitService::commit(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::string msg = params.value("message", "");
  if (msg.empty()) return json{{"error", {{"code", "invalid_params"}, {"message", "Commit message required"}}}};
  std::vector<std::string> args = {"commit", "-m", msg};
  if (params.value("amend", false)) args.push_back("--amend");
  return run_git_json(wt, args);
}

json GitService::checkout(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::string branch = params.value("branch", "");
  bool create = params.value("create", false);
  if (branch.empty()) return json{{"error", {{"code", "invalid_params"}, {"message", "Branch required"}}}};
  std::vector<std::string> args = {"checkout"};
  if (create) args.push_back("-b");
  args.push_back(branch);
  return run_git_json(wt, args);
}

json GitService::fetch(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  return run_git_json(wt, {"fetch", "--prune"}, 60000);
}

json GitService::pull(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  return run_git_json(wt, {"pull", "--ff-only"}, 60000);
}

json GitService::push(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::vector<std::string> args = {"push"};
  if (params.value("setUpstream", false)) {
    std::string remote = params.value("remote", "origin");
    std::string branch = params.value("branch", "HEAD");
    args.push_back("-u");
    args.push_back(remote);
    args.push_back(branch);
  }
  return run_git_json(wt, args, 60000);
}

json GitService::stash(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::string action = params.value("action", "push");
  if (action == "list") {
    auto r = run_git_json(wt, {"stash", "list"});
    return r;
  }
  if (action == "pop" || action == "apply" || action == "drop") {
    std::vector<std::string> args = {"stash", action};
    if (params.contains("ref") && params["ref"].is_string()) args.push_back(params["ref"].get<std::string>());
    return run_git_json(wt, args);
  }
  std::vector<std::string> args = {"stash", "push"};
  if (params.contains("message") && params["message"].is_string()) {
    args.push_back("-m");
    args.push_back(params["message"].get<std::string>());
  }
  return run_git_json(wt, args);
}

json GitService::compute_rebase_state(const std::string& wt) {
  std::string gd = resolve_git_dir(wt);
  if (gd.empty()) return json{{"inProgress", false}};
  std::string rebase_dir = fs::join_path(gd, "rebase-merge");
  if (!fs::is_directory(rebase_dir)) rebase_dir = fs::join_path(gd, "rebase-apply");
  if (!fs::is_directory(rebase_dir)) return json{{"inProgress", false}};

  auto head_res = proc::run_sync(git_bin(), {"rev-parse", "HEAD"}, {.cwd = wt, .timeout_ms = 5000});
  std::string head = trim(head_res.stdout_data);
  std::string step = trim(fs::read_file(fs::join_path(rebase_dir, "msgnum")).value_or("0"));
  std::string total = trim(fs::read_file(fs::join_path(rebase_dir, "end")).value_or("0"));
  std::string onto = trim(fs::read_file(fs::join_path(rebase_dir, "onto")).value_or(""));
  std::string orig_head = trim(fs::read_file(fs::join_path(rebase_dir, "orig-head")).value_or(""));
  std::string head_name = trim(fs::read_file(fs::join_path(rebase_dir, "head-name")).value_or(""));
  return json{
      {"inProgress", true},
      {"head", head},
      {"step", step},
      {"total", total},
      {"onto", onto},
      {"origHead", orig_head},
      {"headName", head_name},
      {"stopToken", make_stop_token(head, step, rebase_dir, onto, orig_head)},
  };
}

json GitService::rebase_state(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"inProgress", false}};
  return compute_rebase_state(wt);
}

json GitService::continue_rebase(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  json state = compute_rebase_state(wt);
  if (!state.value("inProgress", false)) {
    return json{{"ok", false}, {"error", {{"code", "no_rebase"}, {"message", "No rebase in progress"}}}};
  }
  std::string expected = params.value("expectedStopToken", params.value("stopToken", ""));
  if (!expected.empty() && state.value("stopToken", "") != expected) {
    return json{{"ok", false}, {"error", {{"code", "stale_rebase_token"}, {"message", "Rebase state changed; refresh before continuing"}}}};
  }
  proc::ExecOptions opts;
  opts.cwd = wt;
  opts.timeout_ms = 30000;
  opts.env_override["GIT_EDITOR"] = "true";
  opts.env_override["GIT_TERMINAL_PROMPT"] = "0";
  auto res = proc::run_sync(git_bin(), {"rebase", "--continue"}, opts);
  if (res.exit_code != 0) {
    return json{{"ok", false}, {"error", {{"code", "rebase_continue_failed"}, {"message", trim(res.stderr_data)}}}, {"rebase", compute_rebase_state(wt)}};
  }
  return json{{"ok", true}, {"rebase", compute_rebase_state(wt)}};
}

json GitService::abort_rebase(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  return run_git_json(wt, {"rebase", "--abort"});
}

bool GitService::is_unmerged_path(const std::string& wt, const std::string& rel_path) {
  auto r = proc::run_sync(git_bin(), {"ls-files", "-u", "-z", "--", rel_path}, {.cwd = wt, .timeout_ms = 5000});
  return r.exit_code == 0 && !r.stdout_data.empty();
}

json GitService::resolve_conflict(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string rel = params.value("path", "");
  std::string side = params.value("side", params.value("strategy", ""));
  if (wt.empty() || rel.empty()) {
    return json{{"error", {{"code", "invalid_params"}, {"message", "Worktree and path required"}}}};
  }
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  if (!is_unmerged_path(wt, rel)) {
    return json{{"ok", false}, {"error", {{"code", "not_conflicted"}, {"message", "Path is not currently unmerged"}}}};
  }
  if (side == "ours" || side == "theirs") {
    auto c = run_git_json(wt, {"checkout", side == "ours" ? "--ours" : "--theirs", "--", rel});
    if (!c.value("ok", false)) return c;
    return run_git_json(wt, {"add", "--", rel});
  }
  if (side == "mark_resolved" || side == "resolved") {
    return run_git_json(wt, {"add", "--", rel});
  }
  return json{{"error", {{"code", "invalid_strategy"}, {"message", "Unknown conflict strategy: " + side}}}};
}

json GitService::worktree_list(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"worktrees", json::array()}};
  auto r = run_git_json(wt, {"worktree", "list", "--porcelain"});
  if (!r.value("ok", false)) return r;
  json list = json::array();
  std::istringstream iss(r.value("stdout", ""));
  std::string line;
  json cur = json::object();
  while (std::getline(iss, line)) {
    if (line.empty()) {
      if (!cur.empty()) {
        list.push_back(cur);
        cur = json::object();
      }
      continue;
    }
    if (line.rfind("worktree ", 0) == 0) cur["path"] = line.substr(9);
    else if (line.rfind("HEAD ", 0) == 0) cur["head"] = line.substr(5);
    else if (line.rfind("branch ", 0) == 0) cur["branch"] = line.substr(7);
    else if (line == "bare") cur["bare"] = true;
    else if (line == "detached") cur["detached"] = true;
  }
  if (!cur.empty()) list.push_back(cur);
  return json{{"worktrees", list}};
}

json GitService::worktree_create(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string dest = params.value("path", "");
  std::string branch = params.value("branch", "");
  std::string base = params.value("base", "HEAD");
  if (wt.empty() || dest.empty()) {
    return json{{"error", {{"code", "invalid_params"}, {"message", "Missing repo or destination path"}}}};
  }
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::vector<std::string> args = {"worktree", "add"};
  if (!branch.empty()) {
    args.push_back("-b");
    args.push_back(branch);
  }
  args.push_back(dest);
  args.push_back(base);
  return run_git_json(wt, args, 60000);
}

json GitService::worktree_remove(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string target = params.value("path", "");
  bool force = params.value("force", false);
  auto mu = worktree_mutex(wt);
  std::lock_guard<std::mutex> lk(*mu);
  std::vector<std::string> args = {"worktree", "remove"};
  if (force) args.push_back("--force");
  args.push_back(target);
  return run_git_json(wt, args, 30000);
}

json GitService::draft_commit_message(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"message", ""}};
  auto diff_res = run_git_json(wt, {"diff", "--cached", "--stat"});
  std::string stat_txt = trim(diff_res.value("stdout", ""));
  if (stat_txt.empty()) {
    diff_res = run_git_json(wt, {"diff", "--stat"});
    stat_txt = trim(diff_res.value("stdout", ""));
  }
  std::string msg = "chore: update workspace changes";
  if (!stat_txt.empty()) {
    std::istringstream iss(stat_txt);
    std::string first;
    std::getline(iss, first);
    auto bar = first.find('|');
    if (bar != std::string::npos) {
      std::string f = trim(first.substr(0, bar));
      msg = "chore: update " + f;
    }
  }
  return json{{"message", msg}, {"draftedBy", "local-summary"}};
}

json GitService::issue_command_read(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  if (wt.empty()) return json{{"content", ""}};
  std::string primary = fs::join_path(fs::join_path(wt, std::string(brand::kRepoConfigDir)),
                                      std::string(brand::kRepoIssueCommandFile));
  std::string legacy = fs::join_path(fs::join_path(wt, std::string(brand::kLegacyRepoConfigDir)),
                                     std::string(brand::kRepoIssueCommandFile));
  std::string chosen;
  if (fs::path_exists(primary)) chosen = primary;
  else if (fs::path_exists(legacy)) chosen = legacy;
  if (chosen.empty()) return json{{"content", ""}, {"exists", false}};

  struct stat lst {};
  if (::lstat(chosen.c_str(), &lst) != 0 || S_ISLNK(lst.st_mode)) {
    return json{{"error", {{"code", "symlink_forbidden"}, {"message", "issue-command must not be a symlink"}}}};
  }
  std::string rel = chosen.substr(wt.size() + 1);
  if (is_path_tracked_by_git(wt, rel)) {
    return json{{"error", {{"code", "tracked_file_forbidden"}, {"message", "issue-command must not be git-tracked"}}}};
  }
  return json{{"content", fs::read_file(chosen).value_or("")}, {"exists", true}, {"source", rel}};
}

json GitService::issue_command_write(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string content = params.value("content", "");
  if (wt.empty()) return json{{"error", {{"code", "invalid_worktree"}, {"message", "Missing worktree"}}}};
  std::string dir = fs::join_path(wt, std::string(brand::kRepoConfigDir));
  std::string target = fs::join_path(dir, std::string(brand::kRepoIssueCommandFile));
  struct stat lst {};
  if (::lstat(target.c_str(), &lst) == 0 && S_ISLNK(lst.st_mode)) {
    return json{{"error", {{"code", "symlink_forbidden"}, {"message", "Refusing to overwrite symlink"}}}};
  }
  std::string rel = std::string(brand::kRepoConfigDir) + "/" + std::string(brand::kRepoIssueCommandFile);
  if (is_path_tracked_by_git(wt, rel)) {
    return json{{"error", {{"code", "tracked_file_forbidden"}, {"message", "Refusing to write git-tracked issue-command"}}}};
  }
  if (!fs::ensure_dir(dir, 0755) || !fs::write_secure_file_atomic(target, content)) {
    return json{{"error", {{"code", "io_error"}, {"message", "Failed to write issue-command"}}}};
  }
  return json{{"ok", true}, {"path", rel}};
}

json GitService::hosted_review_status(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string gh = gh_bin();
  if (!gh.empty()) {
    auto r = proc::run_sync(gh, {"pr", "view", "--json", "number,title,state,url,headRefName,baseRefName,mergeable"}, {.cwd = wt, .timeout_ms = 10000});
    if (r.exit_code == 0) {
      json pr = json::parse(r.stdout_data, nullptr, false);
      if (!pr.is_discarded()) return json{{"provider", "github"}, {"review", pr}};
    }
  }
  std::string glab = glab_bin();
  if (!glab.empty()) {
    auto r = proc::run_sync(glab, {"mr", "view", "-F", "json"}, {.cwd = wt, .timeout_ms = 10000});
    if (r.exit_code == 0) {
      json mr = json::parse(r.stdout_data, nullptr, false);
      if (!mr.is_discarded()) return json{{"provider", "gitlab"}, {"review", mr}};
    }
  }
  return json{{"provider", nullptr}, {"review", nullptr}};
}

json GitService::github_pr_checks(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string gh = gh_bin();
  if (gh.empty()) return json{{"error", {{"code", "gh_missing"}, {"message", "gh CLI not installed"}}}};
  std::string pr_num = params.contains("prNumber") ? std::to_string(params["prNumber"].get<int>()) : "";

  // Tier 1: GraphQL statusCheckRollup.
  {
    std::vector<std::string> args = {"pr", "view"};
    if (!pr_num.empty()) args.push_back(pr_num);
    args.push_back("--json");
    args.push_back("statusCheckRollup");
    auto r = proc::run_sync(gh, args, {.cwd = wt, .timeout_ms = 10000});
    if (r.exit_code == 0) {
      json obj = json::parse(r.stdout_data, nullptr, false);
      if (!obj.is_discarded() && obj.contains("statusCheckRollup")) {
        return json{{"tier", "graphql"}, {"checks", obj["statusCheckRollup"]}};
      }
    }
  }
  // Tier 2: REST commit check-runs fallback.
  {
    auto sha_r = proc::run_sync(git_bin(), {"rev-parse", "HEAD"}, {.cwd = wt, .timeout_ms = 5000});
    std::string sha = trim(sha_r.stdout_data);
    if (!sha.empty()) {
      auto r = proc::run_sync(gh, {"api", "repos/{owner}/{repo}/commits/" + sha + "/check-runs"}, {.cwd = wt, .timeout_ms = 10000});
      if (r.exit_code == 0) {
        json obj = json::parse(r.stdout_data, nullptr, false);
        if (!obj.is_discarded() && obj.contains("check_runs")) {
          return json{{"tier", "rest"}, {"checks", obj["check_runs"]}};
        }
      }
    }
  }
  // Tier 3: `gh pr checks` CLI fallback.
  {
    std::vector<std::string> args = {"pr", "checks"};
    if (!pr_num.empty()) args.push_back(pr_num);
    args.push_back("--json");
    args.push_back("name,state,link,bucket");
    auto r = proc::run_sync(gh, args, {.cwd = wt, .timeout_ms = 10000});
    json arr = json::parse(r.stdout_data, nullptr, false);
    if (!arr.is_discarded()) return json{{"tier", "cli"}, {"checks", arr}};
  }
  return json{{"tier", "none"}, {"checks", json::array()}};
}

json GitService::github_pr_create(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string gh = gh_bin();
  if (gh.empty()) return json{{"error", {{"code", "gh_missing"}, {"message", "gh CLI not installed"}}}};
  std::vector<std::string> args = {"pr", "create", "--title", params.value("title", ""), "--body", params.value("body", "")};
  if (params.contains("base") && params["base"].is_string() && !params["base"].get<std::string>().empty()) {
    args.push_back("--base");
    args.push_back(params["base"].get<std::string>());
  }
  if (params.value("draft", false)) args.push_back("--draft");
  auto r = proc::run_sync(gh, args, {.cwd = wt, .timeout_ms = 30000});
  if (r.exit_code != 0) return json{{"ok", false}, {"error", {{"code", "gh_error"}, {"message", trim(r.stderr_data)}}}};
  return json{{"ok", true}, {"url", trim(r.stdout_data)}};
}

json GitService::gitlab_mr_list(const json& params) {
  std::string wt = fs::realpath_safe(pick_wt(params));
  std::string glab = glab_bin();
  if (glab.empty()) return json{{"mrs", json::array()}};
  auto r = proc::run_sync(glab, {"mr", "list", "-F", "json"}, {.cwd = wt, .timeout_ms = 10000});
  if (r.exit_code != 0) return json{{"mrs", json::array()}};
  json parsed = json::parse(r.stdout_data, nullptr, false);
  return json{{"mrs", parsed.is_discarded() ? json::array() : parsed}};
}

}  // namespace sunshine::services
