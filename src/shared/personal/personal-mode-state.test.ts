import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS, upsertAgentSlot } from './agent-slots'
import {
  createDefaultRepoOrchestrationConfig,
  resolveEffectiveOrchestrationRoster
} from './repo-orchestration-config'
import {
  buildLeaderContextPrompt,
  cancelInFlightWorkerBaton,
  completeWorkerBatonReturn,
  createInitialPersonalRepoModeState,
  notifyRepoConfigSaved,
  recordWorkerBatonDispatched,
  startDevModeRun,
  switchPersonalMode
} from './personal-mode-state'

describe('Create/Dev dual mode, global-default Dev runs, and handoff-boundary hot modification', () => {
  it('allows starting Dev Mode directly with global default roster (configRevision = 0)', () => {
    const initial = createInitialPersonalRepoModeState('/repo/no-override', 0)
    const dev = startDevModeRun(initial, 'run_global_1', 0)
    expect(dev.mode).toBe('dev')
    expect(dev.activeDevRun?.runId).toBe('run_global_1')
    expect(dev.activeDevRun?.appliedRevision).toBe(0)

    const effectiveRoster = resolveEffectiveOrchestrationRoster(null, DEFAULT_AGENT_SLOTS)
    const prompt = buildLeaderContextPrompt({
      repoPath: '/repo/no-override',
      state: dev,
      effectiveRoster
    })
    expect(prompt).toContain('全局默认团队配置')
    expect(prompt).toContain('Dev Mode (开发模式)')
    expect(prompt).toContain('agy-leader')
    expect(prompt).toContain('claude-engineer')
    expect(prompt).toContain('codex-auditor')
    expect(prompt).not.toContain('独裁者')
  })

  it('never kills an in-flight Layer 2 worker when switching to Create Mode and editing .orca/; activates the new revision on baton return', () => {
    let state = createInitialPersonalRepoModeState('/repo/app', 1)
    state = startDevModeRun(state, 'run_dev_1', 1)
    state = recordWorkerBatonDispatched(state, 'ctx_baton_1', 0)

    expect(state.mode).toBe('dev')
    expect(state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_baton_1'])
    expect(state.activeDevRun?.appliedRevision).toBe(1)

    state = switchPersonalMode(state, 'create')
    expect(state.mode).toBe('create')
    expect(state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_baton_1'])

    state = notifyRepoConfigSaved(state, 2)
    expect(state.latestConfigRevision).toBe(2)
    expect(state.activeDevRun?.appliedRevision).toBe(1)
    expect(state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_baton_1'])
    expect(state.pendingHotReload).toBe(true)

    state = switchPersonalMode(state, 'dev')
    expect(state.pendingHotReload).toBe(true)

    const returned = completeWorkerBatonReturn(state, 'ctx_baton_1')
    expect(returned.hotReloadedToRevision).toBe(2)
    expect(returned.state.activeDevRun?.appliedRevision).toBe(2)
    expect(returned.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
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

  it('builds mode-aware Leader prompts with worker models, responsibilities, source, and hot-reload state', () => {
    const customSlots = upsertAgentSlot(DEFAULT_AGENT_SLOTS, {
      id: 'claude-engineer',
      name: '前端主程员工',
      harness: 'claude',
      role: 'worker',
      launchConfig: { model: 'sonnet' },
      responsibilities: '负责 React 与 Tailwind 界面交付'
    })
    const config = createDefaultRepoOrchestrationConfig(customSlots, '2026-12-23T00:00:00.000Z')
    const effectiveRoster = resolveEffectiveOrchestrationRoster(config, DEFAULT_AGENT_SLOTS)

    let state = createInitialPersonalRepoModeState('/repo/app', 1)
    state = startDevModeRun(state, 'run_dev_3', 1)
    state = recordWorkerBatonDispatched(state, 'ctx_baton_9', 0)
    state = notifyRepoConfigSaved(state, 2)

    const devPrompt = buildLeaderContextPrompt({
      repoPath: '/repo/app',
      state,
      effectiveRoster
    })
    expect(devPrompt).toContain('Dev Mode (开发模式)')
    expect(devPrompt).toContain('项目专属配置')
    expect(devPrompt).toContain('待生效热更新')
    expect(devPrompt).toContain('ctx_baton_9')
    expect(devPrompt).toContain('前端主程员工')
    expect(devPrompt).toContain('--model sonnet')
    expect(devPrompt).toContain('负责 React 与 Tailwind 界面交付')
    expect(devPrompt).toContain('codex-auditor')

    const createPrompt = buildLeaderContextPrompt({
      repoPath: '/repo/app',
      state: switchPersonalMode(state, 'create'),
      effectiveRoster
    })
    expect(createPrompt).toContain('Create Mode (创造模式)')
    expect(createPrompt).toContain('请勿中断它们')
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
    expect(partial.state.activeDevRun?.appliedRevision).toBe(1)
    expect(partial.state.pendingHotReload).toBe(true)

    const drained = completeWorkerBatonReturn(partial.state, 'ctx_wave_2')
    expect(drained.hotReloadedToRevision).toBe(2)
    expect(drained.state.activeDevRun?.currentStepIndex).toBe(1)
    expect(drained.state.activeDevRun?.awaitingDictatorReview).toBe(true)
    expect(drained.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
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
