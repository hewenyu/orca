import { MOBILE_AGENT_SESSION_RPC_METHODS } from './runtime-rpc-mobile-agent-session-methods'
import { PAIRED_DESKTOP_METHODS } from './runtime-rpc-mobile-paired-desktop-methods'
import { MOBILE_BOT_RPC_METHODS } from './runtime-rpc-mobile-bot-methods'
import { MOBILE_HOST_UPDATE_RPC_METHODS } from './runtime-rpc-mobile-host-update-methods'
import { MOBILE_MCP_SERVER_RPC_METHODS } from './runtime-rpc-mobile-mcp-server-methods'
import { MOBILE_ORCA_ACCOUNT_RPC_METHODS } from './runtime-rpc-mobile-orca-account-methods'
import { MOBILE_PROJECT_RPC_METHODS } from './runtime-rpc-mobile-project-methods'
import { DEFAULT_SCOPE_HOST_METHODS } from './runtime-rpc-mobile-tracker-methods'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

// Execution-host routes follow the configured target; paired-desktop routes stay with the relaying Mac;
// default-scope-host routes follow the target, else the Mac's default host. This table also defines mobile allowlisting.
export type MobileRpcMethodRoute = 'execution-host' | 'paired-desktop' | 'default-scope-host'

const taskFileMethods = [
  'files.createFile',
  'files.list',
  'files.open',
  'files.pathsExist',
  'files.read',
  'files.readChunk',
  'files.readDir',
  'files.readDocPreview',
  'files.readPreview',
  'files.resolveTerminalPath',
  'files.search',
  'files.searchPaths',
  // Upload into a workspace folder (files.upload.staged.v1): bytes stage outside the worktree, the commit never replaces a file.
  'files.uploadBegin',
  'files.saveChunk',
  'files.uploadCommit',
  'files.saveAbort',
  'files.stat',
  'files.writeIfUnchanged',
  // The Files browser's New Folder, Rename, Duplicate and Delete on the workspace's host; no-clobber, and
  // owner-fenced like files.createFile. Gated on files.mobile-explorer-mutations.v1. Delete is permanent.
  'files.copy',
  'files.createDir',
  'files.delete',
  'files.rename'
] as const
export const MOBILE_TASK_FILE_METHODS: ReadonlySet<string> = new Set(taskFileMethods)

const prefix = (ns: string, names: string): readonly string[] =>
  names.split(' ').map((name) => `${ns}.${name}`)

export const EXECUTION_HOST_METHODS = [
  ...(PERSONAL_PHASE1_SURFACES.orcaCloudAccount ? MOBILE_ORCA_ACCOUNT_RPC_METHODS : []),
  // A relayed phone asks the server itself for its own pairing; the server refuses any other caller.
  'pairing.delegatedMobileDevice.createOffer',
  ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
    ? [
        ...prefix(
          'ui',
          'getJiraQuickFilters setJiraQuickFilters getJiraSavedFilters mutateJiraSavedFilters'
        ),
        'linear.resolveCurrentIssue'
      ]
    : []),
  ...(PERSONAL_PHASE1_SURFACES.aiProviderAccounts
    ? prefix('accounts', 'antigravityList antigravitySelect')
    : []),
  'agent.launch',
  'agent.launchReplay',
  // Agent ids, chat records and transcripts live on the host that runs the agent.
  'agent.list',
  'agent.read',
  'agent.send',
  'agent.show',
  'agent.wait',
  // Read state lives with the host whose worktree.ps reports it.
  'agentActivity.clear',
  'agentActivity.setRead',
  ...(PERSONAL_PHASE1_SURFACES.claudeAgentTeams
    ? prefix('agentTeams', 'prepareLaunch tmuxCompat')
    : []),
  ...(PERSONAL_PHASE1_SURFACES.bots
    ? [...MOBILE_BOT_RPC_METHODS, ...prefix('connector.slackMirror', 'set post status')]
    : []),
  ...(PERSONAL_PHASE1_SURFACES.mcpManagement ? MOBILE_MCP_SERVER_RPC_METHODS : []),
  ...MOBILE_HOST_UPDATE_RPC_METHODS,
  // Transcripts live on the host that ran the agent, which is also where resume launches it.
  'aiVault.listSessions',
  'aiVault.prepareSessionHandoffPrompt',
  'aiVault.prepareSessionResume',
  'aiVault.resolveSessionTitles',
  'aiVault.searchSessions',
  'aiVault.searchStatus',
  ...(PERSONAL_PHASE1_SURFACES.automations
    ? prefix('automation', 'list show create update delete runNow runs')
    : []),
  ...(PERSONAL_PHASE1_SURFACES.embeddedBrowser
    ? prefix(
        'browser',
        'back certificate.proceed dialogAccept dialogDismiss forward goto keyboardInsertText keypress mouseClick mouseDown mouseMove mouseUp mouseWheel pagePromptAnswer profileList reload screencast screencast.ack screencast.unsubscribe stop tabCreate viewport'
      )
    : []),
  // Pasted images must land on the host whose terminal reads the path.
  'clipboard.abortImageUpload',
  'clipboard.appendImageUploadChunk',
  'clipboard.commitImageUpload',
  'clipboard.saveImageAsTempFile',
  'clipboard.startImageUpload',
  ...taskFileMethods,
  'files.browseServerDir',
  'files.openDiff',
  'files.readChatImage',
  'files.readTerminalArtifact',
  'files.readTerminalArtifactChunk',
  'files.readTerminalArtifactPreview',
  // Files explorer search inside file contents; the host trims the reply to the phone's content budget.
  'files.statTerminalArtifact',
  // Phone edits of workspace files; the host's disk precondition refuses a save over a newer desktop change.
  'files.writeTerminalArtifact',
  'git.abortMerge',
  'git.abortRebase',
  // Read-only: the delete confirm names ignored files (.env) that removing the worktree would lose.
  'git.atRiskLocalFiles',
  'git.branchCompare',
  'git.branchDiff',
  'git.bulkStage',
  'git.bulkUnstage',
  'git.cancelGenerateCommitMessage',
  'git.cancelGeneratePullRequestFields',
  'git.checkIgnored',
  'git.checkout',
  'git.commit',
  'git.commitCompare',
  'git.commitDiff',
  'git.completeMerge',
  'git.diff',
  'git.discard',
  'git.discoverCommitMessageModels',
  'git.fastForward',
  'git.fetch',
  'git.forkSync',
  'git.generateCommitMessage',
  'git.generatePullRequestFields',
  'git.history',
  'git.localBranches',
  'git.pull',
  'git.push',
  'git.rebaseFromBase',
  'git.remoteCommitUrl',
  'git.resolveConflict',
  'git.stage',
  'git.status',
  'git.taskFolderStatus',
  'git.taskFolderMemberDiff',
  'git.unstage',
  'git.upstreamStatus',
  // Repo-scoped provider calls run where the desktop runs them: on the repo's host, with its login.
  'github.addIssueComment',
  'github.addPRReviewComment',
  'github.addPRReviewCommentReply',
  'github.countWorkItems',
  'github.createIssue',
  'github.uploadAttachment',
  'github.listAssignableUsers',
  'github.listLabels',
  'github.listWorkItems',
  'github.markPRDraft',
  'github.markPRReadyForReview',
  'github.mergePR',
  'github.prCheckDetails',
  'github.prChecks',
  'github.prComments',
  'github.prFileContents',
  'github.prForBranch',
  'github.removePRReviewers',
  'github.repoIssueSource',
  'github.repoSlug',
  'github.requestPRReviewers',
  'github.rerunPRChecks',
  'github.resolveReviewThread',
  'github.setPRAutoMerge',
  'github.setPRFileViewed',
  'github.updateIssue',
  'github.updatePR',
  'github.updatePRState',
  'github.updatePRTitle',
  'github.workItem',
  // Cross-repo lookup: lets the mobile Smart picker resolve a pasted github.com URL for a different repo.
  'github.workItemByOwnerRepo',
  'github.workItemDetails',
  'gitlab.addIssueComment',
  'gitlab.addMRComment',
  'gitlab.createIssue',
  'gitlab.jobTrace',
  'gitlab.listAssignableUsers',
  'gitlab.listWorkItems',
  'gitlab.mergeMR',
  'gitlab.resolveMRDiscussion',
  'gitlab.retryJob',
  'gitlab.todos',
  'gitlab.updateIssue',
  'gitlab.updateMR',
  'gitlab.updateMRReviewers',
  'gitlab.updateMRState',
  // Mobile Smart picker: resolve a pasted GitLab URL to an exact issue/MR (MR listing reuses gitlab.listWorkItems).
  'gitlab.workItemByPath',
  'gitlab.workItemDetails',
  // Shell and agent availability are facts about the machine that spawns the process.
  'host.gitBash.isAvailable',
  'host.platform',
  'host.pwsh.isAvailable',
  'host.wsl.isAvailable',
  'host.wsl.listDistros',
  'preflight.check',
  'preflight.detectAgents',
  'preflight.installedAgents',
  'preflight.refreshAgents',
  'hostedReview.create',
  'hostedReview.createStacked',
  'hostedReview.detectProvider',
  'hostedReview.forBranch',
  'hostedReview.getCreationEligibility',
  'markdown.readTab',
  'markdown.saveTab',
  'nativeChat.readSession',
  'nativeChat.subscribe',
  'nativeChat.unsubscribe',
  // Sender cards resolve on the host that owns the orchestration records.
  'orchestration.partyLocation',
  'orchestration.partyOpen',
  // A coordinator chat's worker prompts wait on the host that runs its workers.
  'orchestration.workerApprovalsSubscribe',
  'orchestration.workerApprovalsUnsubscribe',
  'orchestration.approvalAnswer',
  // Read-only: the chat's worker strip. Stop and Clear stay on the desktop (the host refuses a phone).
  'orchestration.workerDockRead',
  'orchestration.workerDockSubscribe',
  // The worker's own host keeps it open and owns its countdown; older phones still report typing and viewing.
  'orchestration.workerTerminalUserInput',
  'orchestration.workerChatTouch',
  'orchestration.workerAutoClose',
  'orchestration.workerKeepOpen',
  ...MOBILE_PROJECT_RPC_METHODS,
  'settings.getAgentLaunch',
  // The host that owns the workspace scans its skills.
  'skills.discover',
  ...(PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
    ? [
        'preflight.detectRemoteAgents',
        ...prefix('pairedServerAsks', 'list decide servers'),
        ...prefix('ssh', 'connect getState listRemovedTargetLabels listTargetSummaries listTargets')
      ]
    : []),
  // A targeted status is the server's own, so a server workspace gates on what that server supports.
  'status.get',
  'session.readTerminalScrollback',
  'session.tabs.activate',
  'session.tabs.close',
  'session.tabs.closeLifecycle',
  'session.tabs.createTerminal',
  'session.tabs.list',
  'session.tabs.openFile',
  'session.tabs.terminalShellChoices',
  'session.tabs.listAll',
  'session.tabs.move',
  ...(['session.tabs.reopenClosed'] as const),
  'session.tabs.subscribe',
  'session.tabs.subscribeAll',
  'session.tabs.unsubscribe',
  'session.tabs.unsubscribeAll',
  ...MOBILE_AGENT_SESSION_RPC_METHODS,
  'terminal.ackOutput',
  'terminal.adoptOrphans',
  'terminal.agentStatus',
  'terminal.clearBuffer',
  'terminal.close',
  'terminal.closeAll',
  'terminal.closeTab',
  'terminal.create',
  'terminal.createAgentSession',
  'terminal.ensureAgentSession',
  'terminal.focus',
  'terminal.inspectProcess',
  'terminal.isRunningAgent',
  'terminal.list',
  'terminal.multiplex',
  'terminal.openInputSession',
  'terminal.read',
  'terminal.rename',
  'terminal.send',
  'terminal.setDisplayMode',
  'terminal.subscribe',
  'terminal.unsubscribe',
  'terminal.updateViewport',
  'terminal.wait',
  'worktree.activate',
  'worktree.create',
  'worktree.forceDeleteBranch',
  // Read-only: the Bots section lists the workspaces a bot's workers made from its home.
  'worktree.lineageList',
  'worktree.list',
  'worktree.listRetiredNames',
  'worktree.prefetchCreateBase',
  'worktree.ps',
  'worktree.resolveMrBase',
  'worktree.resolvePrBase',
  'worktree.rm',
  'worktree.runApprovedSetup',
  'worktree.set',
  'worktree.show',
  'worktree.sleep'
] as const

export const MOBILE_RPC_METHOD_ROUTES: ReadonlyMap<string, MobileRpcMethodRoute> = new Map([
  ...PAIRED_DESKTOP_METHODS.map((method) => [method, 'paired-desktop'] as const),
  ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
    ? DEFAULT_SCOPE_HOST_METHODS.map((method) => [method, 'default-scope-host'] as const)
    : []),
  ...EXECUTION_HOST_METHODS.map((method) => [method, 'execution-host'] as const)
])
