import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS } from './agent-slots'
import { createStarterRepoOrchestrationConfig } from './repo-orchestration-config'
import {
  buildDictatorModePrompt,
  cancelInFlightWorkerBaton,
  completeWorkerBatonReturn,
  createInitialPersonalRepoModeState,
  notifyRepoConfigSaved,
  recordWorkerBatonDispatched,
  startDevModeRun,
  switchPersonalMode
} from './personal-mode-state'

describe('Create/Dev dual mode and handoff-boundary hot modification', () => {
  it('never kills an in-flight Layer 2 worker when switching to Create Mode and editing .orca/; activates the new revision on baton return', () => {
    let state = createInitialPersonalRepoModeState('/repo/app', 1)
    state = startDevModeRun(state, 'run_dev_1', 1)
    state = recordWorkerBatonDispatched(state, 'ctx_baton_1', 0)

    expect(state.mode).toBe('dev')
    expect(state.activeDevRun?.inFlightWorkerDispatchId).toBe('ctx_baton_1')
    expect(state.activeDevRun?.appliedRevision).toBe(1)

    // User switches to Create Mode mid-run to update `.orca/orchestration.json`.
    state = switchPersonalMode(state, 'create')
    expect(state.mode).toBe('create')
    expect(state.activeDevRun?.inFlightWorkerDispatchId).toBe('ctx_baton_1')

    // Saving rev 2 queues hot-reload without disturbing the running worker.
    state = notifyRepoConfigSaved(state, 2)
    expect(state.latestConfigRevision).toBe(2)
    expect(state.activeDevRun?.appliedRevision).toBe(1)
    expect(state.activeDevRun?.inFlightWorkerDispatchId).toBe('ctx_baton_1')
    expect(state.pendingHotReload).toBe(true)

    // User switches back to Dev Mode; rev 2 is still queued while ctx_baton_1 finishes.
    state = switchPersonalMode(state, 'dev')
    expect(state.pendingHotReload).toBe(true)

    // When ctx_baton_1 completes and returns to the Dictator, rev 2 immediately activates for the next baton.
    const returned = completeWorkerBatonReturn(state, 'ctx_baton_1')
    expect(returned.hotReloadedToRevision).toBe(2)
    expect(returned.state.activeDevRun?.appliedRevision).toBe(2)
    expect(returned.state.activeDevRun?.inFlightWorkerDispatchId).toBeNull()
    expect(returned.state.activeDevRun?.awaitingDictatorReview).toBe(true)
    expect(returned.state.activeDevRun?.currentStepIndex).toBe(1)
    expect(returned.state.pendingHotReload).toBe(false)
  })

  it('applies config saves immediately when no Layer 2 worker is currently in-flight', () => {
    let state = createInitialPersonalRepoModeState('/repo/app', 1)
    state = startDevModeRun(state, 'run_dev_2', 1)
    state = notifyRepoConfigSaved(state, 3)

    expect(state.activeDevRun?.appliedRevision).toBe(3)
    expect(state.pendingHotReload).toBe(false)
  })

  it('builds mode-aware Dictator prompts containing slot preferences, repo workflow, and hot-reload state', () => {
    const config = createStarterRepoOrchestrationConfig(
      DEFAULT_AGENT_SLOTS,
      '2026-12-21T00:00:00.000Z'
    )
    let state = createInitialPersonalRepoModeState('/repo/app', 1)
    state = startDevModeRun(state, 'run_dev_3', 1)
    state = recordWorkerBatonDispatched(state, 'ctx_baton_9', 0)
    state = notifyRepoConfigSaved(state, 2)

    const devPrompt = buildDictatorModePrompt({
      repoPath: '/repo/app',
      state,
      slots: DEFAULT_AGENT_SLOTS,
      repoConfig: config
    })
    expect(devPrompt).toContain('Dev Mode (开发模式)')
    expect(devPrompt).toContain('Pending hot-reload')
    expect(devPrompt).toContain('ctx_baton_9')
    expect(devPrompt).toContain('claude-executor')
    expect(devPrompt).toContain('codex-auditor')

    const createPrompt = buildDictatorModePrompt({
      repoPath: '/repo/app',
      state: switchPersonalMode(state, 'create'),
      slots: DEFAULT_AGENT_SLOTS,
      repoConfig: config
    })
    expect(createPrompt).toContain('Create Mode (创造模式)')
    expect(createPrompt).toContain('Do NOT kill them')
  })

  it('advances stepIndex, sets awaitingDictatorReview, and hot-reloads only when a concurrent wave fully drains', () => {
    let state = createInitialPersonalRepoModeState('/repo/app', 1)
    state = startDevModeRun(state, 'run_dev_wave', 1)
    state = recordWorkerBatonDispatched(state, 'ctx_wave_1', 0)
    state = recordWorkerBatonDispatched(state, 'ctx_wave_2')
    state = notifyRepoConfigSaved(state, 2)

    expect(state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_wave_1', 'ctx_wave_2'])
    expect(state.pendingHotReload).toBe(true)

    const partial = completeWorkerBatonReturn(state, 'ctx_wave_1')
    expect(partial.hotReloadedToRevision).toBeNull()
    expect(partial.state.activeDevRun?.currentStepIndex).toBe(0)
    expect(partial.state.activeDevRun?.awaitingDictatorReview).toBe(false)
    expect(partial.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_wave_2'])
    expect(partial.state.activeDevRun?.inFlightWorkerDispatchId).toBe('ctx_wave_2')
    expect(partial.state.activeDevRun?.appliedRevision).toBe(1)
    expect(partial.state.pendingHotReload).toBe(true)

    const drained = completeWorkerBatonReturn(partial.state, 'ctx_wave_2')
    expect(drained.hotReloadedToRevision).toBe(2)
    expect(drained.state.activeDevRun?.currentStepIndex).toBe(1)
    expect(drained.state.activeDevRun?.awaitingDictatorReview).toBe(true)
    expect(drained.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
    expect(drained.state.activeDevRun?.inFlightWorkerDispatchId).toBeNull()
    expect(drained.state.activeDevRun?.appliedRevision).toBe(2)
    expect(drained.state.pendingHotReload).toBe(false)
  })

  it('produces identical review and step state regardless of complete-then-cancel vs cancel-then-complete order', () => {
    let base = createInitialPersonalRepoModeState('/repo/app', 1)
    base = startDevModeRun(base, 'run_dev_mixed', 1)
    base = recordWorkerBatonDispatched(base, 'ctx_a', 0)
    base = recordWorkerBatonDispatched(base, 'ctx_b')
    base = notifyRepoConfigSaved(base, 2)

    const completeThenCancel = cancelInFlightWorkerBaton(
      completeWorkerBatonReturn(base, 'ctx_a').state,
      'ctx_b'
    )
    const cancelThenComplete = completeWorkerBatonReturn(
      cancelInFlightWorkerBaton(base, 'ctx_b'),
      'ctx_a'
    ).state

    expect(completeThenCancel.activeDevRun).toEqual(cancelThenComplete.activeDevRun)
    expect(completeThenCancel.activeDevRun?.currentStepIndex).toBe(1)
    expect(completeThenCancel.activeDevRun?.awaitingDictatorReview).toBe(true)
    expect(completeThenCancel.activeDevRun?.appliedRevision).toBe(2)
    expect(completeThenCancel.pendingHotReload).toBe(false)
  })
})
