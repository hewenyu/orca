#include "daemon/rpc_git_files.hpp"

#include "common/uuid.hpp"

namespace sunshine::daemon {

RpcGitFiles::RpcGitFiles(services::FilesService& files,
                         services::TrashService& trash,
                         services::GitService& git,
                         services::PortsService& ports,
                         services::LinkPreviewService& links,
                         services::SkillsService& skills,
                         services::AiVaultService& vault,
                         RpcSubscriptionTable& subs)
    : files_(files),
      trash_(trash),
      git_(git),
      ports_(ports),
      links_(links),
      skills_(skills),
      vault_(vault),
      subs_(subs) {}

json RpcGitFiles::dispatch(const std::string& method,
                           const json& params,
                           const RpcContext& ctx,
                           bool& handled) {
  handled = true;

  // Files
  if (method == "files.readDir") return files_.read_dir(params);
  if (method == "files.readPreview") return files_.read_preview(params);
  if (method == "files.read") return files_.read(params);
  if (method == "files.readChunk") return files_.read_chunk(params);
  if (method == "files.stat") return files_.stat(params);
  if (method == "files.writeIfUnchanged") return files_.write_if_unchanged(params);
  if (method == "files.formatText") return files_.format_text(params);
  if (method == "files.createFile") return files_.create_file(params);
  if (method == "files.createDir") return files_.create_dir(params);
  if (method == "files.createDirNoClobber") return files_.create_dir_no_clobber(params);
  if (method == "files.copy") return files_.copy(params);
  if (method == "files.delete") return files_.remove(params);
  if (method == "files.rename") return files_.rename(params);
  if (method == "files.list") return files_.list(params);
  if (method == "files.listAll") return files_.list_all(params);
  if (method == "files.searchPaths") return files_.search_paths(params);
  if (method == "files.search") return files_.search(params, ctx.cancel_flag);
  if (method == "files.browseServerDir") return files_.browse_server_dir(params);
  if (method == "files.pathsExist") return files_.paths_exist(params);
  if (method == "files.resolveTerminalPath") return files_.resolve_terminal_path(params);
  if (method == "files.uploadBegin") return files_.upload_begin(params);
  if (method == "files.saveChunk") return files_.save_chunk(params);
  if (method == "files.uploadCommit") return files_.upload_commit(params);
  if (method == "files.saveAbort") return files_.save_abort(params);
  if (method == "files.watch") {
    std::vector<std::string> paths;
    if (params.contains("paths") && params["paths"].is_array()) {
      for (const auto& p : params["paths"]) {
        if (p.is_string()) paths.push_back(p.get<std::string>());
      }
    }
    std::string sid = params.value("subscriptionId", "watch_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    std::string err;
    std::string wid = files_.start_watch(
        params.value("rootPath", params.value("worktreePath", "")),
        paths,
        [emit, sid](const json& ev) {
          if (emit) emit(sid, ev);
        },
        err);
    if (wid.empty()) return json{{"error", {{"code", "watch_failed"}, {"message", err}}}};
    subs_.add(ctx.conn_id, sid, [this, wid]() { files_.stop_watch(wid); });
    return json{{"subscriptionId", sid}, {"watchId", wid}};
  }

  // Shell / Trash
  if (method == "shell.fileOperation") return trash_.file_operation(params);
  if (method == "shell.openInFileManager") return trash_.open_in_file_manager(params);
  if (method == "shell.openInExternalEditor") return trash_.open_in_external_editor(params);
  if (method == "shell.terminalTypography") {
    return json{{"fontFamily", "monospace"}, {"fontSize", 13}};
  }

  // Git / Repo issue command / Hosted review
  if (method == "git.status") return git_.status(params);
  if (method == "git.diff") return git_.diff(params);
  if (method == "git.log" || method == "git.history") return git_.log(params);
  if (method == "git.localBranches" || method == "git.branches") return git_.branches(params);
  if (method == "git.stage" || method == "git.bulkStage") return git_.stage(params);
  if (method == "git.unstage" || method == "git.bulkUnstage") return git_.unstage(params);
  if (method == "git.discard") return git_.discard(params);
  if (method == "git.commit") return git_.commit(params);
  if (method == "git.checkout") return git_.checkout(params);
  if (method == "git.fetch") return git_.fetch(params);
  if (method == "git.pull") return git_.pull(params);
  if (method == "git.push") return git_.push(params);
  if (method == "git.stash") return git_.stash(params);
  if (method == "git.rebaseState") return git_.rebase_state(params);
  if (method == "git.continueRebase") return git_.continue_rebase(params);
  if (method == "git.abortRebase") return git_.abort_rebase(params);
  if (method == "git.resolveConflict") return git_.resolve_conflict(params);
  if (method == "git.worktreeList") return git_.worktree_list(params);
  if (method == "git.generateCommitMessage" || method == "git.generatePullRequestFields") {
    return git_.draft_commit_message(params);
  }
  if (method == "git.cancelGeneratePullRequestFields") return json{{"ok", true}};
  if (method == "git.discoverCommitMessageModels") return json{{"models", json::array()}};

  if (method == "repo.issueCommandRead") return git_.issue_command_read(params);
  if (method == "repo.issueCommandWrite") return git_.issue_command_write(params);

  if (method == "hostedReview.forBranch") return git_.hosted_review_status(params);
  if (method == "hostedReview.getCreationEligibility") return json{{"eligible", true}};
  if (method == "hostedReview.create") return git_.github_pr_create(params);

  if (method == "github.prChecks" || method == "github.prCheckDetails") return git_.github_pr_checks(params);
  if (method == "github.prComments") return json{{"comments", json::array()}};
  if (method == "github.listBindableAccounts") return json{{"accounts", json::array()}};
  if (method == "github.validateAccountBinding") return json{{"valid", true}};
  if (method == "github.workItemByOwnerRepo") return json{{"item", nullptr}};
  if (method == "gitlab.workItemDetails") return json{{"item", nullptr}};
  if (method == "gitlab.listWorkItems") return git_.gitlab_mr_list(params);

  // Ports
  if (method == "workspacePorts.scan") return ports_.scan(params);
  if (method == "workspacePorts.scanHost") return ports_.scan_host(params);
  if (method == "workspacePorts.killHost") return ports_.kill_host(params);
  if (method == "workspacePorts.probePage") return ports_.probe_page(params);

  // Link Preview
  if (method == "linkPreview.get") return links_.get(params);
  if (method == "linkPreview.image") return links_.image(params);

  // Skills
  if (method == "skills.discover") return skills_.discover(params);
  if (method == "skills.planBundledOrca") return skills_.plan_bundled_orca(params);
  if (method == "skills.executeBundledOrca") return skills_.execute_bundled_orca(params);
  if (method == "skills.autoUpdateBundledOrca") return skills_.auto_update_bundled_orca(params);
  if (method == "skills.previewDelete") return skills_.preview_delete(params);
  if (method == "skills.delete") return skills_.remove(params);

  // AI Vault
  if (method == "aiVault.searchStatus") return vault_.search_status();
  if (method == "aiVault.setSearchEnabled") return vault_.set_search_enabled(params);
  if (method == "aiVault.clearSearchIndex") return vault_.clear_search_index();
  if (method == "aiVault.getScanProgress") {
    json cur = vault_.get_scan_progress();
    std::string req_key = params.value("scanKey", "");
    if (!req_key.empty()) {
      if (cur.contains("scanKey") && cur.value("scanKey", "") == req_key && cur.contains("progress")) {
        return cur["progress"];
      }
      return json(nullptr);
    }
    return cur.contains("progress") ? cur["progress"] : json(nullptr);
  }
  if (method == "aiVault.subscribeScanProgress") {
    std::string sid = params.value("subscriptionId", "vault_" + generate_uuid_v4().substr(0, 8));
    auto emit = ctx.emit_event;
    uint64_t id = vault_.subscribe_scan_progress([emit, sid](const json& st) {
      if (emit) emit(sid, st);
    });
    subs_.add(ctx.conn_id, sid, [this, id]() { vault_.unsubscribe_scan_progress(id); });
    if (emit) emit(sid, json{{"type", "ready"}});
    return json{{"subscriptionId", sid}, {"type", "ready"}};
  }
  if (method == "aiVault.listSessions") return vault_.list_sessions(params);
  if (method == "aiVault.listSubagentSessions") return vault_.list_subagent_sessions(params);
  if (method == "aiVault.searchSessions") return vault_.search(params);
  if (method == "aiVault.getFirstUserPrompt") return vault_.get_first_user_prompt(params);
  if (method == "aiVault.resolveSessionTitles") return vault_.resolve_session_titles(params);
  if (method == "aiVault.deleteSession") return vault_.delete_session(params);
  if (method == "aiVault.prepareSessionResume") return vault_.resume_session(params);
  if (method == "aiVault.prepareSessionHandoffPrompt") return vault_.build_handoff_prompt(params);

  handled = false;
  return json{};
}

}  // namespace sunshine::daemon
