import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { worktreeIdentityKey } from '../../../shared/worktree/id'
import {
  applyWorkspaceCleanupRepoOverride,
  buildFolderMembership,
  selectOwnedCleanupSummaries,
  summaryIdentity,
  type FolderMembershipIndex
} from './workspace-cleanup-folder-membership'
import {
  pairedFolderChildrenOnce,
  type PairedFolderChildren
} from './workspace-cleanup-paired-folder-children'
import { scanWorkspaceCleanup } from '../../ipc/workspace-cleanup/workspace-cleanup-scan'
import { backfillWorkspaceCleanupPRCache } from '../../ipc/workspace-cleanup/workspace-cleanup-pr-backfill'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId
} from '../../../shared/execution-host/execution-host'
import {
  WORKSPACE_CLEANUP_TARGET_BATCH_LIMIT,
  type WorkspaceCleanupCandidate
} from '../../../shared/workspace-cleanup/workspace-cleanup'
import {
  hasEnabledGeneralWorkspaceCleanupRule,
  type ResolvedWorkspaceCleanupPolicy,
  type WorkspaceCleanupRepoOverride,
  type WorkspaceCleanupRules
} from '../../../shared/workspace-cleanup/workspace-cleanup-policy'
import type { WorkspaceCleanupEvaluationInput } from '../../../shared/workspace-cleanup/workspace-cleanup-evaluation'
import type { WorkspaceCleanupWorkspaceRef } from '../../../shared/workspace-cleanup/workspace-cleanup-run'
import { shortWorkspaceCleanupBranchName } from '../../../shared/workspace-cleanup/workspace-cleanup-candidate-fields'
import {
  applyBotWorkspaceEvidence,
  collectBotCleanupPostGitContext,
  collectBotCleanupPreGitContext,
  resolveWorkspaceCleanupPolicyScope
} from './workspace-cleanup-bot-evidence-collection'
import {
  createPassBotAutomationIndex,
  type BotAutomationIndex
} from './workspace-cleanup-bot-automation-index'
import type { WorkspaceCleanupGitEvidencePass } from '../../ipc/workspace-cleanup/workspace-cleanup-git-evidence-reuse'
import {
  cleanupInputWithoutGit,
  dirtyEditorWorktreeIds,
  findBotCleanupPRBackfillIds,
  isOwnedCleanupSummary,
  listWorkspaceCleanupOwnedRepos,
  needsCleanupGitEvidence,
  withCleanupHostBlockers
} from './workspace-cleanup-host-evidence'
import {
  workspaceCleanupPaneAgentStates,
  type WorkspaceCleanupPaneAgentStates
} from './workspace-cleanup-terminal-activity'
import { PERSONAL_PHASE1_SURFACES } from '../../../shared/personal/phase1-surface-policy'

export { listWorkspaceCleanupOwnedRepos } from './workspace-cleanup-host-evidence'

const WORKTREE_PS_LIMIT = 100_000

export type WorkspaceCleanupWorkspace = {
  ref: WorkspaceCleanupWorkspaceRef
  repo: Repo
  policy: ResolvedWorkspaceCleanupPolicy
  input: WorkspaceCleanupEvaluationInput
  paneAgentStates: WorkspaceCleanupPaneAgentStates
  removing: boolean
  /** Its host identity; every workspace here is this host's. */
  identity: string
  /** The host identities of the worktrees its folder workspace lists, on any host. */
  folderSiblings: readonly string[]
  /** Local folder key (`folder:<id>`) when this workspace belongs to a folder on this host. */
  localFolderKey: string | null
  findPairedHeldFolders: FolderMembershipIndex['findPairedHeldFolders']
  readPairedFolderChildren: () => Promise<PairedFolderChildren>
}

async function scanTargets(
  store: RuntimeStore,
  runtime: OrcaRuntimeService,
  worktreeIds: string[],
  signal: AbortSignal | undefined,
  readAutomationIndex: (() => BotAutomationIndex) | undefined,
  gitEvidenceReuse: WorkspaceCleanupGitEvidencePass | undefined
): Promise<Map<string, WorkspaceCleanupCandidate>> {
  const candidates = new Map<string, WorkspaceCleanupCandidate>()
  for (let start = 0; start < worktreeIds.length; start += WORKSPACE_CLEANUP_TARGET_BATCH_LIMIT) {
    const batch = worktreeIds.slice(start, start + WORKSPACE_CLEANUP_TARGET_BATCH_LIMIT)
    // Re-stat activity: a time rule must not fire on a stale persisted stamp.
    const result = await scanWorkspaceCleanup(
      store,
      { worktreeIds: batch, refreshActivity: true },
      // Without the orchestration store the scan can't prove a worker was released.
      {
        signal,
        getOrchestrationDb: () => runtime.getExistingOrchestrationDb(),
        findAutomationRun: readAutomationIndex
          ? (runId) => {
              const r = readAutomationIndex().readRun(runId)
              return r.status === 'ok' ? r.run : undefined
            }
          : () => undefined,
        gitEvidenceReuse
      }
    )
    for (const c of result.candidates) {
      // A same-id repo row on another host scans too; only this host's checkout is evidence here.
      if (normalizeExecutionHostId(c.executionHostId) === LOCAL_EXECUTION_HOST_ID) {
        candidates.set(c.worktreeId, c)
      }
    }
  }
  return candidates
}

/** Every workspace this process owns, with the evidence the evaluator reads; one id narrows it for a
 * re-check, to that workspace and its folder siblings as listed now when `withFolderSiblings` is set. */
export async function collectWorkspaceCleanupWorkspaces(args: {
  store: RuntimeStore
  runtime: OrcaRuntimeService
  globalRules: WorkspaceCleanupRules
  now: number
  /** Wall-clock reader evaluated after Git/bot-item reads so closed-review TTL checks use decision time. */
  reviewNow?: () => number
  worktreeId?: string
  withFolderSiblings?: boolean
  /** Narrows a full listing to every owned member of one local folder for a group recheck. */
  folderKey?: string
  /** Narrows a scoped pass to selected worktrees plus their local folder siblings. */
  onlyWorktreeIds?: ReadonlySet<string>
  /** The scan's read of paired servers, or a fresh reader for pre-removal rechecks. */
  readPairedFolderChildren?: () => Promise<PairedFolderChildren>
  /** Pass-scoped automation index reader reused across initial scan, backfill refresh, and rechecks. */
  readAutomationIndex?: () => BotAutomationIndex
  /** Scopes a preview pass to one repo with a hypothetical policy without mutating the store. */
  repoOverride?: WorkspaceCleanupRepoOverride
  /** Background runner pass only; removal rechecks never pass it, so they always read fresh. */
  gitEvidenceReuse?: WorkspaceCleanupGitEvidencePass
  signal?: AbortSignal
}): Promise<WorkspaceCleanupWorkspace[]> {
  const { store, runtime, globalRules, now, worktreeId, folderKey, repoOverride, signal } = args
  const botOrAutomationEnabled =
    PERSONAL_PHASE1_SURFACES.bots || PERSONAL_PHASE1_SURFACES.automations
  const localAutomationIndex =
    !botOrAutomationEnabled || args.readAutomationIndex
      ? null
      : createPassBotAutomationIndex(store, runtime)
  const readAutomationIndex = botOrAutomationEnabled
    ? (args.readAutomationIndex ?? localAutomationIndex!.read)
    : undefined
  try {
    const repos = applyWorkspaceCleanupRepoOverride(
      listWorkspaceCleanupOwnedRepos(store),
      repoOverride
    )
    if (!repos) {
      return []
    }
    // A targeted re-check projects only its worktree; a folder re-check projects once for the group.
    const scopedWorktreeId = args.withFolderSiblings || folderKey ? undefined : worktreeId
    const { policies, anyRuleEnabled, anyGeneralRuleEnabled } = resolveWorkspaceCleanupPolicyScope({
      repos,
      globalRules,
      scopedWorktreeId
    })
    // When general rules are on, backfill before getWorktreePs so active/live blockers reflect post-backfill state.
    if (anyGeneralRuleEnabled && !repoOverride && !args.onlyWorktreeIds) {
      await backfillWorkspaceCleanupPRCache({
        store,
        runtime,
        worktreeId: scopedWorktreeId,
        signal
      })
    }
    const readPairedFolderChildren =
      args.readPairedFolderChildren ?? pairedFolderChildrenOnce(runtime)
    const repoOverrideId = repoOverride?.repoId
    const loadSummaries = async () => {
      const ps = await runtime.getWorktreePs(WORKTREE_PS_LIMIT, true, false, scopedWorktreeId)
      if (ps.truncated) {
        throw new Error('Could not list every workspace on this host.')
      }
      const membership = buildFolderMembership(store, ps.worktrees, runtime)
      const owned = ps.worktrees.filter((s) => isOwnedCleanupSummary(s, repos))
      return {
        membership,
        summaries: selectOwnedCleanupSummaries({ owned, membership, ...args, repoOverrideId })
      }
    }
    let { membership, summaries } = await loadSummaries()
    const scopedIds =
      repoOverride || args.onlyWorktreeIds
        ? summaries
            .filter((s) => hasEnabledGeneralWorkspaceCleanupRule(policies.get(s.repoId)!.rules))
            .map((s) => s.worktreeId)
        : []
    if (scopedIds.length > 0) {
      await backfillWorkspaceCleanupPRCache({ store, runtime, worktreeIds: scopedIds, signal })
      ;({ membership, summaries } = await loadSummaries())
    }
    const basePre = { store, runtime, anyRuleEnabled, readAutomationIndex, signal }
    let preGit = botOrAutomationEnabled
      ? await collectBotCleanupPreGitContext({ ...basePre, summaries })
      : null

    // Backfill PR cache for candidate bot worktrees and any bot-associated stale unlinked closed PRs.
    const backfillIds = preGit
      ? await findBotCleanupPRBackfillIds({
          ...basePre,
          summaries,
          repos,
          policies,
          preGit,
          anyGeneralRuleEnabled,
          hasRepoOverride: repoOverride !== undefined || args.onlyWorktreeIds !== undefined,
          alreadyBackfilledIds: scopedIds,
          now: args.reviewNow ? args.reviewNow() : now
        })
      : []
    if (backfillIds.length > 0) {
      await backfillWorkspaceCleanupPRCache({
        store,
        runtime,
        worktreeIds: backfillIds,
        includeClosedUnlinked: true,
        signal
      })
      // Full passes reuse the first inventory (removals always run a fresh pre-removal recheck); rechecks refresh after backfill.
      if (worktreeId !== undefined || folderKey !== undefined) {
        ;({ membership, summaries } = await loadSummaries())
        preGit = await collectBotCleanupPreGitContext({ ...basePre, summaries })
      }
    }

    const gitTargets = summaries
      .filter((s) =>
        needsCleanupGitEvidence(
          s,
          policies.get(s.repoId)!.rules,
          now,
          preGit?.potentialBotIds.has(s.worktreeId) ?? false
        )
      )
      .map((s) => s.worktreeId)
    const candidates = await scanTargets(
      store,
      runtime,
      gitTargets,
      signal,
      readAutomationIndex,
      args.gitEvidenceReuse
    )
    // Fresh scan reads Git directly, so catch branch switches or HEAD detachments inside getWorktreePs's short cache window.
    const freshSummaries = summaries.map((s) => {
      const c = candidates.get(s.worktreeId)
      const liveBranch = c ? (c.branch === 'HEAD' ? '' : `refs/heads/${c.branch}`) : s.branch
      return liveBranch !== s.branch ? { ...s, branch: liveBranch } : s
    })
    const botCtx = preGit
      ? await collectBotCleanupPostGitContext({
          ...basePre,
          repos,
          summaries: freshSummaries,
          anyGeneralRuleEnabled,
          preGit
        })
      : null

    const dirtyEditors = dirtyEditorWorktreeIds(store, runtime)
    const scanned = new Set(gitTargets)
    const reviewAt = args.reviewNow ? args.reviewNow() : now
    return summaries.map((summary, index) => {
      const repo = repos.get(summary.repoId)!
      const candidate = candidates.get(summary.worktreeId)
      const freshSummary = freshSummaries[index]!
      // A target Git no longer lists carries no evidence, so it can only be kept.
      const baseInput: WorkspaceCleanupEvaluationInput =
        candidate ??
        (scanned.has(summary.worktreeId)
          ? { ...cleanupInputWithoutGit(summary), blockers: ['git-status-error'] }
          : cleanupInputWithoutGit(summary))
      const dirty = dirtyEditors.has(worktreeIdentityKey(summary.worktreeId))
      const hostInput = withCleanupHostBlockers(baseInput, summary, dirty)
      const folderSiblings = membership.siblingsOf(summary)
      const localFolderKey = membership.localFolderKeyOf(summary)
      const input = botCtx
        ? applyBotWorkspaceEvidence({
            summary: freshSummary,
            repo,
            store,
            runtime,
            now: reviewAt,
            hostInput,
            botCtx,
            isSharedFolderMember: localFolderKey !== null || folderSiblings.length > 0
          })
        : hostInput
      return {
        ref: {
          worktreeId: summary.worktreeId,
          ...(candidate?.executionHostId ? { executionHostId: candidate.executionHostId } : {}),
          repoId: repo.id,
          repoName: repo.displayName,
          displayName: summary.displayName,
          branch: shortWorkspaceCleanupBranchName(freshSummary.branch),
          path: summary.path
        },
        repo,
        policy: policies.get(summary.repoId)!,
        input,
        paneAgentStates: workspaceCleanupPaneAgentStates(summary),
        removing: summary.removing === true,
        identity: summaryIdentity(summary),
        folderSiblings,
        localFolderKey,
        findPairedHeldFolders: membership.findPairedHeldFolders,
        readPairedFolderChildren
      }
    })
  } finally {
    localAutomationIndex?.dispose()
  }
}
