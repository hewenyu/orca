import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { hasUnsettledOrchestrationDispatch } from '../../../../shared/agent-status/contracts/agent-status-types'
import { agentTurnEndedUncleanly } from '../../../../shared/agent-status/lifecycle/agent-main-agent-verdict'
import { isLiveResumeAnchorForCompletedAgent } from '../../../../shared/agent-session/lifecycle/resume/live-resume-anchor-record'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'
import type { RuntimeTerminalAttention } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import { markPaneSleeping } from '../surface/pane-start-statuses'
import { OrcaRuntimeWithStopExactTerminalsForWorktree } from './worktree-terminal-stop-targets'
import { applyWorktreeSleepResumeRecords } from './worktree-sleep-resume-records'

type IdlePane = {
  worktreeId: string
  paneKey: string
  ptyId: string
  receivedAt: number
  sessionId: string
}

export function canHibernateIdleAgent(
  target: IdlePane,
  row: AgentStatusIpcPayload | undefined,
  attention: RuntimeTerminalAttention,
  idleMs: number,
  now: number
): boolean {
  if (
    !row ||
    row.state !== 'done' ||
    row.paneKey !== target.paneKey ||
    row.worktreeId !== target.worktreeId ||
    row.receivedAt !== target.receivedAt ||
    row.providerSession?.id !== target.sessionId ||
    row.connectionId ||
    row.executionHost === 'shared' ||
    row.structuredHost ||
    row.restoredUnconfirmed ||
    row.providerSessionOnly ||
    row.programStatusOnly ||
    row.paneSleep ||
    row.subagents?.length ||
    agentTurnEndedUncleanly(row) ||
    hasUnsettledOrchestrationDispatch(row.orchestration) ||
    (row.programStatus && row.programStatus.state !== 'done') ||
    attention.shownRemotely ||
    target.worktreeId === FLOATING_TERMINAL_WORKTREE_ID
  ) {
    return false
  }
  // Input during or after work may be an unsent draft, even if the done hook just arrived.
  if (
    attention.lastInputAt !== null &&
    (!row.turnStartedAt || attention.lastInputAt >= row.turnStartedAt)
  ) {
    return false
  }
  return (
    row.stateStartedAt > 0 && now - Math.max(row.stateStartedAt, row.turnEndedAt ?? 0) >= idleMs
  )
}

export abstract class OrcaRuntimeWithIdleAgentHibernation extends OrcaRuntimeWithStopExactTerminalsForWorktree {
  async hibernateIdleAgent(target: IdlePane) {
    const { paneKey, ptyId, worktreeId } = target
    const skipped = { hibernated: false }
    return this.runWorktreeTerminalMutation(worktreeId, async () => {
      const incarnation = this.getPtyRecordForPaneKey(paneKey)?.incarnationId
      if (!incarnation) {
        return skipped
      }
      const hostId = this.getWorkspaceSessionHostIdForWorktree(worktreeId)
      const eligible = () => {
        const settings = this.store?.getSettings()
        if (!settings?.experimentalAgentHibernation) {
          return false
        }
        const idle = settings.agentHibernationIdleMs
        const delay = typeof idle === 'number' && idle >= 60000 && idle <= 86400000 ? idle : 1800000
        const pty = this.getPtyRecordForPaneKey(paneKey)
        if (
          !pty?.connected ||
          pty.ptyId !== ptyId ||
          pty.incarnationId !== incarnation ||
          pty.worktreeId !== worktreeId ||
          pty.connectionId ||
          pty.worktreeInferredFromCwd ||
          pty.lastAgentStatus === 'working' ||
          pty.lastAgentStatus === 'permission'
        ) {
          return false
        }
        const row = this.getAgentStatusSnapshotFn?.().find((item) => item.paneKey === paneKey)
        if (
          !row ||
          !canHibernateIdleAgent(target, row, this.getTerminalAttention(ptyId), delay, Date.now())
        ) {
          return false
        }
        const identity = this.readPaneAgentIdentity(paneKey)
        const saved =
          this.store?.getWorkspaceSession?.(hostId)?.sleepingAgentSessionsByPaneKey?.[paneKey]
        return (
          !!identity &&
          !identity.ended &&
          !identity.suspended &&
          identity.executionHost !== 'shared' &&
          isLiveResumeAnchorForCompletedAgent(row, saved, worktreeId) &&
          isLiveResumeAnchorForCompletedAgent(identity.status, saved, worktreeId)
        )
      }
      // Only the server's existing live resume anchor can authorize sleep. A caller cannot inject one.
      if (!eligible()) {
        return skipped
      }
      const capture = await this.sleepResumeRecords.capture(worktreeId, new Set([ptyId]))
      const item = capture.get(ptyId)
      if (
        !item ||
        item.records.length !== 1 ||
        item.retiredPaneKeys.length ||
        item.records[0]?.paneKey !== paneKey ||
        item.records[0].providerSession.id !== target.sessionId ||
        !eligible()
      ) {
        return skipped
      }
      const changed = new Error('idle_agent_changed')
      try {
        const result = await this.stopExactTerminalsForWorktree(`id:${worktreeId}`, [ptyId], {
          targetOnly: true,
          keepHistory: true,
          validateBeforeStop: () => {
            if (!eligible()) {
              throw changed
            }
          }
        })
        if (!result.postStopVerified) {
          throw new Error(result.postStopFailure ?? 'terminal_exact_stop_unverified')
        }
      } catch (error) {
        if (error === changed) {
          return skipped
        }
        throw error
      }
      markPaneSleeping(this.paneStartStatuses, paneKey)
      await this.inResumeRecordOrder(() =>
        this.commitWorkspaceSessionEdit(hostId, (session) =>
          applyWorktreeSleepResumeRecords(session, capture, [ptyId])
        )
      )
      return { hibernated: true }
    })
  }
}
