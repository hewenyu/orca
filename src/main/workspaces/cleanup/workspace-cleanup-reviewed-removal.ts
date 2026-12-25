import type { z } from 'zod'
import type { WorkspaceCleanupRemoveReviewedParams } from '../../../shared/rpc-contract/workspace-cleanup/workspace-cleanup-runner-params'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { worktreeIdentityKey } from '../../../shared/worktree/id'
import { hasWorktreeAtRiskLocalFiles } from '../../../shared/worktree/removal/at-risk-local-files'
import { scanWorkspaceCleanup } from '../../ipc/workspace-cleanup/workspace-cleanup-scan'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  deleteLostContact,
  observeTerminals,
  runWorkspaceLifecycleCommand,
  workspaceLifecycleKey
} from '../../runtime/workspaces/lifecycle/workspace-lifecycle-commands'
import { dirtyEditorWorktreeIds, withCleanupHostBlockers } from './workspace-cleanup-host-evidence'
import { readWorkspaceCleanupRemovalEvidence } from './workspace-cleanup-terminal-activity'
import { readLocalWorktreeMeta } from './workspace-cleanup-bot-ownership'

type Review = z.infer<typeof WorkspaceCleanupRemoveReviewedParams>

export function removeReviewedWorkspace(
  runtime: OrcaRuntimeService,
  review: Review,
  signal?: AbortSignal
) {
  const { worktreeId } = review
  const selector = `id:${worktreeId}`
  const hostId = LOCAL_EXECUTION_HOST_ID
  const store = runtime.requireStore()
  async function verify() {
    signal?.throwIfAborted()
    const scan = await scanWorkspaceCleanup(
      store,
      {
        worktreeIds: [worktreeId],
        includeAllWorkspaces: true,
        refreshActivity: true
      },
      {
        signal,
        getOrchestrationDb: () => runtime.getExistingOrchestrationDb(),
        botHoldsRuntime: runtime
      }
    )
    const candidate = scan.candidates[0]
    if (
      scan.errors.length ||
      scan.candidates.length !== 1 ||
      !candidate ||
      candidate.worktreeId !== worktreeId ||
      candidate.path !== review.path ||
      candidate.executionHostId !== hostId ||
      candidate.connectionId !== null ||
      candidate.branch !== review.branch ||
      candidate.fingerprint !== review.fingerprint ||
      candidate.git.clean !== true ||
      candidate.git.checkedAt == null ||
      candidate.git.missingCheckout ||
      !candidate.git.atRiskLocalFiles ||
      hasWorktreeAtRiskLocalFiles(candidate.git.atRiskLocalFiles)
    ) {
      throw new Error('The workspace changed. Review it again before deleting.')
    }
    const evidence = await readWorkspaceCleanupRemovalEvidence(runtime, worktreeId)
    signal?.throwIfAborted()
    const meta = readLocalWorktreeMeta(store, worktreeId)
    const dirty = dirtyEditorWorktreeIds(store, runtime).has(worktreeIdentityKey(worktreeId))
    if (
      !evidence ||
      evidence.terminalBlocker ||
      meta?.instanceId !== review.instanceId ||
      meta.isPinned ||
      withCleanupHostBlockers(candidate, evidence.summary, dirty).blockers.length
    ) {
      throw new Error('The workspace is in use or protected. Check it before deleting.')
    }
  }
  async function run() {
    await verify()
    const target = await runtime.resolveWorktreeRemovalTarget(selector, hostId)
    if (
      target.id !== worktreeId ||
      target.instanceId !== review.instanceId ||
      target.path !== review.path
    ) {
      throw new Error('The workspace changed. Review it again before deleting.')
    }
    signal?.throwIfAborted()
    const result = await runtime.removeManagedWorktree(selector, {
      hostId,
      force: false,
      deleteBranch: false,
      runHooks: false,
      resolvedTarget: target,
      waitForBackgroundRemoval: true,
      beforePtyStop: verify
    })
    return { removed: !result.removing && !result.replacementCheckoutAtPath }
  }
  return runWorkspaceLifecycleCommand(
    runtime.workspaceLifecycle,
    workspaceLifecycleKey(hostId, worktreeId),
    {
      kind: 'delete',
      run,
      lostContact: deleteLostContact,
      observe: observeTerminals(runtime, selector),
      delete: { key: null, force: false, label: worktreeId }
    }
  )
}
