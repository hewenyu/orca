import { formatAgentSlotsBriefForDictator, type AgentSlot } from './agent-slots'
import type { RepoOrchestrationConfig } from './repo-orchestration-config'

export type PersonalWorkMode = 'create' | 'dev'

export type ActiveDevRunState = {
  runId: string
  /** Revision of `.orca/orchestration.json` governing the active/most-recent baton. */
  appliedRevision: number
  currentStepIndex: number
  /** Non-null while a Layer 2 frontline worker is actively executing a baton. */
  inFlightWorkerDispatchId: string | null
  /** True after a worker returns its baton until the Layer 1 Dictator reviews and dispatches the next baton. */
  awaitingDictatorReview: boolean
}

export type PersonalRepoModeState = {
  repoPath: string
  mode: PersonalWorkMode
  latestConfigRevision: number
  activeDevRun: ActiveDevRunState | null
  /** True when `.orca/orchestration.json` changed while a Layer 2 worker is still in-flight; takes effect on next handoff. */
  pendingHotReload: boolean
}

export function createInitialPersonalRepoModeState(
  repoPath: string,
  latestConfigRevision = 0
): PersonalRepoModeState {
  return {
    repoPath,
    mode: 'create',
    latestConfigRevision,
    activeDevRun: null,
    pendingHotReload: false
  }
}

/**
 * Switches between Create Mode and Dev Mode.
 * Mid-run hot modification rule: switching Dev -> Create while a Layer 2 worker is in-flight
 * NEVER kills or cancels the worker; `activeDevRun` remains intact until the baton returns.
 */
export function switchPersonalMode(
  state: PersonalRepoModeState,
  targetMode: PersonalWorkMode
): PersonalRepoModeState {
  if (state.mode === targetMode) {
    return state
  }
  return {
    ...state,
    mode: targetMode
  }
}

export function startDevModeRun(
  state: PersonalRepoModeState,
  runId: string,
  configRevision: number
): PersonalRepoModeState {
  if (configRevision < 1) {
    throw new Error('Cannot start Dev Mode without a saved .orca/orchestration.json config.')
  }
  return {
    ...state,
    mode: 'dev',
    latestConfigRevision: Math.max(state.latestConfigRevision, configRevision),
    activeDevRun: {
      runId,
      appliedRevision: configRevision,
      currentStepIndex: 0,
      inFlightWorkerDispatchId: null,
      awaitingDictatorReview: false
    },
    pendingHotReload: false
  }
}

/**
 * Records a `.orca/orchestration.json` update saved during Create Mode (or direct repo edit).
 * - If a Layer 2 worker is currently executing a baton: marks `pendingHotReload = true` and leaves
 *   the active worker untouched (`appliedRevision` stays frozen until the baton returns).
 * - If no worker is in-flight: promotes `appliedRevision` immediately.
 */
export function notifyRepoConfigSaved(
  state: PersonalRepoModeState,
  newRevision: number
): PersonalRepoModeState {
  const latestConfigRevision = Math.max(state.latestConfigRevision, newRevision)
  const run = state.activeDevRun
  if (!run) {
    return {
      ...state,
      latestConfigRevision,
      pendingHotReload: false
    }
  }
  if (run.inFlightWorkerDispatchId !== null) {
    return {
      ...state,
      latestConfigRevision,
      pendingHotReload: latestConfigRevision > run.appliedRevision
    }
  }
  return {
    ...state,
    latestConfigRevision,
    activeDevRun: {
      ...run,
      appliedRevision: latestConfigRevision
    },
    pendingHotReload: false
  }
}

/** Records the Layer 1 Dictator dispatching a Layer 2 worker baton. Duplicate registration of the same in-flight dispatch is a no-op so pending hot-reloads never promote mid-baton. */
export function recordWorkerBatonDispatched(
  state: PersonalRepoModeState,
  dispatchId: string,
  stepIndex?: number
): PersonalRepoModeState {
  const run = state.activeDevRun
  if (!run) {
    return state
  }
  if (run.inFlightWorkerDispatchId === dispatchId) {
    return state
  }
  if (run.inFlightWorkerDispatchId !== null) {
    throw new Error(
      `Cannot dispatch a new baton while Layer 2 worker ${run.inFlightWorkerDispatchId} is still in-flight.`
    )
  }
  return {
    ...state,
    activeDevRun: {
      ...run,
      appliedRevision: Math.max(run.appliedRevision, state.latestConfigRevision),
      currentStepIndex: stepIndex ?? run.currentStepIndex,
      inFlightWorkerDispatchId: dispatchId,
      awaitingDictatorReview: false
    },
    pendingHotReload: false
  }
}

/** Releases an in-flight baton if worker startup fails before delivery, applying any queued hot-reload. */
export function cancelInFlightWorkerBaton(
  state: PersonalRepoModeState,
  dispatchId: string
): PersonalRepoModeState {
  const run = state.activeDevRun
  if (!run || run.inFlightWorkerDispatchId !== dispatchId) {
    return state
  }
  const nextRevision = Math.max(run.appliedRevision, state.latestConfigRevision)
  return {
    ...state,
    activeDevRun: {
      ...run,
      appliedRevision: nextRevision,
      inFlightWorkerDispatchId: null
    },
    pendingHotReload: false
  }
}

/**
 * Called when the active Layer 2 worker finishes its baton (`worker_done`) and returns to the Dictator.
 * Activates any queued `.orca/orchestration.json` hot-modification immediately for the next baton.
 */
export function completeWorkerBatonReturn(
  state: PersonalRepoModeState,
  dispatchId: string
): { state: PersonalRepoModeState; hotReloadedToRevision: number | null } {
  const run = state.activeDevRun
  if (!run || run.inFlightWorkerDispatchId !== dispatchId) {
    return { state, hotReloadedToRevision: null }
  }
  const shouldHotReload = state.latestConfigRevision > run.appliedRevision
  const nextRevision = shouldHotReload ? state.latestConfigRevision : run.appliedRevision
  return {
    state: {
      ...state,
      activeDevRun: {
        ...run,
        appliedRevision: nextRevision,
        currentStepIndex: run.currentStepIndex + 1,
        inFlightWorkerDispatchId: null,
        awaitingDictatorReview: true
      },
      pendingHotReload: false
    },
    hotReloadedToRevision: shouldHotReload ? nextRevision : null
  }
}

export function finishDevModeRun(state: PersonalRepoModeState): PersonalRepoModeState {
  return {
    ...state,
    activeDevRun: null,
    pendingHotReload: false
  }
}

/**
 * Builds the Layer 1 Dictator context prompt reflecting the active mode (Create vs Dev),
 * all configured Agent Slots + user preference notes, repo `.orca/orchestration.json`,
 * and any hot-modify boundary status.
 */
export function buildDictatorModePrompt(args: {
  repoPath: string
  state: PersonalRepoModeState
  slots: readonly AgentSlot[]
  repoConfig: RepoOrchestrationConfig | null
}): string {
  const { repoPath, state, slots, repoConfig } = args
  const sections: string[] = [
    '# Orca Personal — Layer 1 Dictator Context',
    `- Target repository: \`${repoPath}\``,
    `- Active mode: **${state.mode === 'create' ? 'Create Mode (创造模式)' : 'Dev Mode (开发模式)'}**`,
    '- Topology law: You are the sole Layer 1 Dictator. Dispatch Layer 2 workers directly; Layer 2 workers cannot spawn Layer 3 sub-workers or chat with each other.',
    '',
    formatAgentSlotsBriefForDictator(slots)
  ]

  if (state.mode === 'create') {
    sections.push(
      '',
      '## Create Mode Responsibilities',
      '- Collaborate directly with the human user for brainstorming, dynamic exploration, and customizing this repository’s two-layer organization and workflow.',
      '- Inspect the target repository and match work to Layer 2 slots using the user preference notes above.',
      '- Persist the finalized two-layer organization and workflow to `.orca/orchestration.json` inside the target repository so it evolves in Git.',
      state.activeDevRun?.inFlightWorkerDispatchId
        ? `- **Mid-run hot-modify active:** Layer 2 worker \`${state.activeDevRun.inFlightWorkerDispatchId}\` is still finishing its current baton (rev ${state.activeDevRun.appliedRevision}). Do NOT kill it; saving `.concat(
            '`.orca/orchestration.json` queues the new revision to take effect automatically on the next handoff.'
          )
        : '- Saving `.orca/orchestration.json` takes effect immediately for Dev Mode.'
    )
  } else {
    sections.push(
      '',
      '## Dev Mode Responsibilities (Dictator-Supervised Execution)',
      '- Execute the workflow defined in `.orca/orchestration.json`.',
      '- **Mandatory per-step dictator review:** Personally inspect every Layer 2 worker’s deliverable before dispatching the next baton. Escalate to the human user only on final close-out or genuine blockers.'
    )
    if (state.activeDevRun) {
      sections.push(
        `- Active Dev Run: \`${state.activeDevRun.runId}\` (applied rev ${state.activeDevRun.appliedRevision}, step index ${state.activeDevRun.currentStepIndex}, awaitingDictatorReview=${state.activeDevRun.awaitingDictatorReview})`
      )
      if (state.pendingHotReload) {
        sections.push(
          `- **Pending hot-reload:** `.concat(
            `rev ${state.latestConfigRevision} is queued and will activate automatically once in-flight worker \`${state.activeDevRun.inFlightWorkerDispatchId}\` returns.`
          )
        )
      }
    }
  }

  if (repoConfig) {
    sections.push(
      '',
      `## Repository Organization & Workflow (\`.orca/orchestration.json\` rev ${repoConfig.revision})`,
      `- Dictator slot: \`${repoConfig.dictatorSlotId}\``,
      '- Layer 2 role bindings:',
      ...repoConfig.workerBindings.map(
        (b) => `  - \`${b.roleId}\` → slot \`${b.slotId}\`: ${b.responsibility}`
      ),
      '- Workflow batons:',
      ...repoConfig.workflow.map(
        (step, idx) =>
          `  ${idx + 1}. \`${step.stepId}\` (${step.title}) — role \`${step.roleId}\` | Goal: ${step.objective} | Dictator acceptance: ${step.dictatorAcceptanceCriteria}`
      )
    )
  } else {
    sections.push(
      '',
      '## Repository Organization & Workflow',
      '- No `.orca/orchestration.json` exists in this repository yet. Author and save it in Create Mode before entering Dev Mode.'
    )
  }

  return sections.join('\n')
}
