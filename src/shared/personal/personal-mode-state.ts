import type { AgentSlotInput } from './agent-slots'
import {
  formatOrchestrationRosterForLeader,
  resolveEffectiveOrchestrationRoster,
  type EffectiveOrchestrationRoster,
  type RepoOrchestrationConfig
} from './repo-orchestration-config'

export { formatOrchestrationRosterForLeader }

export type PersonalWorkMode = 'create' | 'dev'

export type ActiveDevRunState = {
  runId: string
  appliedRevision: number
  currentStepIndex: number
  inFlightWorkerDispatchIds: string[]
  waveHasCompletedReturn?: boolean
  awaitingDictatorReview: boolean
}

export type PersonalRepoModeState = {
  repoPath: string
  mode: PersonalWorkMode
  latestConfigRevision: number
  activeDevRun: ActiveDevRunState | null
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
  configRevision = 0
): PersonalRepoModeState {
  const normalizedRevision = Math.max(0, Math.trunc(configRevision))
  return {
    ...state,
    mode: 'dev',
    latestConfigRevision: Math.max(state.latestConfigRevision, normalizedRevision),
    activeDevRun: {
      runId,
      appliedRevision: normalizedRevision,
      currentStepIndex: 0,
      inFlightWorkerDispatchIds: [],
      waveHasCompletedReturn: false,
      awaitingDictatorReview: false
    },
    pendingHotReload: false
  }
}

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
  if (run.inFlightWorkerDispatchIds.length > 0) {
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

export function recordWorkerBatonDispatched(
  state: PersonalRepoModeState,
  dispatchId: string,
  stepIndex?: number
): PersonalRepoModeState {
  const run = state.activeDevRun
  if (!run) {
    return state
  }
  if (run.inFlightWorkerDispatchIds.includes(dispatchId)) {
    return state
  }
  const hadInFlight = run.inFlightWorkerDispatchIds.length > 0
  const nextInFlight = [...run.inFlightWorkerDispatchIds, dispatchId]
  return {
    ...state,
    activeDevRun: {
      ...run,
      appliedRevision: hadInFlight
        ? run.appliedRevision
        : Math.max(run.appliedRevision, state.latestConfigRevision),
      currentStepIndex: stepIndex ?? run.currentStepIndex,
      inFlightWorkerDispatchIds: nextInFlight,
      waveHasCompletedReturn: hadInFlight ? Boolean(run.waveHasCompletedReturn) : false,
      awaitingDictatorReview: false
    },
    pendingHotReload: hadInFlight ? state.pendingHotReload : false
  }
}

export function cancelInFlightWorkerBaton(
  state: PersonalRepoModeState,
  dispatchId: string
): PersonalRepoModeState {
  const run = state.activeDevRun
  if (!run || !run.inFlightWorkerDispatchIds.includes(dispatchId)) {
    return state
  }
  const remaining = run.inFlightWorkerDispatchIds.filter((id) => id !== dispatchId)
  const drained = remaining.length === 0
  const nextRevision = drained
    ? Math.max(run.appliedRevision, state.latestConfigRevision)
    : run.appliedRevision
  const waveHadCompletion = drained && run.waveHasCompletedReturn === true
  return {
    ...state,
    activeDevRun: {
      ...run,
      appliedRevision: nextRevision,
      currentStepIndex: waveHadCompletion ? run.currentStepIndex + 1 : run.currentStepIndex,
      inFlightWorkerDispatchIds: remaining,
      waveHasCompletedReturn: drained ? false : Boolean(run.waveHasCompletedReturn),
      awaitingDictatorReview: waveHadCompletion ? true : run.awaitingDictatorReview
    },
    pendingHotReload: drained ? false : state.pendingHotReload
  }
}

export function completeWorkerBatonReturn(
  state: PersonalRepoModeState,
  dispatchId: string
): { state: PersonalRepoModeState; hotReloadedToRevision: number | null } {
  const run = state.activeDevRun
  if (!run || !run.inFlightWorkerDispatchIds.includes(dispatchId)) {
    return { state, hotReloadedToRevision: null }
  }
  const remaining = run.inFlightWorkerDispatchIds.filter((id) => id !== dispatchId)
  const drained = remaining.length === 0
  const shouldHotReload = drained && state.latestConfigRevision > run.appliedRevision
  const nextRevision = shouldHotReload ? state.latestConfigRevision : run.appliedRevision
  return {
    state: {
      ...state,
      activeDevRun: {
        ...run,
        appliedRevision: nextRevision,
        currentStepIndex: drained ? run.currentStepIndex + 1 : run.currentStepIndex,
        inFlightWorkerDispatchIds: remaining,
        waveHasCompletedReturn: !drained,
        awaitingDictatorReview: drained ? true : run.awaitingDictatorReview
      },
      pendingHotReload: drained ? false : state.pendingHotReload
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

export type BuildLeaderContextPromptInput = {
  repoPath: string
  state: PersonalRepoModeState
  effectiveRoster: EffectiveOrchestrationRoster
}

export function buildLeaderContextPrompt(args: BuildLeaderContextPromptInput): string {
  const { repoPath, state, effectiveRoster } = args
  const rosterSourceSummary =
    effectiveRoster.source === 'project'
      ? `项目专属配置 (\`.orca/orchestration.json\` rev ${effectiveRoster.revision})`
      : '全局默认团队配置（当前项目未创建 `.orca/orchestration.json` 覆盖）'

  const sections: string[] = [
    '# Sunshine — Leader 编排上下文（两层团队模式）',
    `- 目标项目: \`${repoPath}\``,
    `- 当前工作模式: **${state.mode === 'create' ? 'Create Mode (创造模式)' : 'Dev Mode (开发模式)'}**`,
    `- 生效团队来源: ${rosterSourceSummary}`,
    '- 两层架构规则: 你是当前项目唯一的 **Layer 1 Leader**。只有 Leader 可以通过 Sunshine 编排向 **一线员工 (Layer 2)** 派发任务；一线员工可以使用各自工具内置的子代理独立完成任务，但禁止通过 Sunshine 派生 Layer 3 员工，也禁止与其他一线员工直接对话。',
    '- 同工具多实例: 角色与底层工具解耦，你可以按需向同一工具派生多个相互隔离的一线员工实例（例如由 agy Leader 派生独立的 agy 实例做界面评审）。',
    '',
    formatOrchestrationRosterForLeader(effectiveRoster)
  ]

  if (state.mode === 'create') {
    sections.push(
      '',
      '## 创造模式职责（Create Mode）',
      '- 与用户直接沟通需求、发散方案、探索代码，并根据项目特点随时调整本项目的 Leader 与一线员工分工。',
      '- 未创建项目级 `.orca/orchestration.json` 时，项目自动沿用全局默认团队配置；如需为本项目定制专属 Leader、模型或一线员工，可将配置保存到 `.orca/orchestration.json`（覆盖全局默认）。',
      state.activeDevRun && state.activeDevRun.inFlightWorkerDispatchIds.length > 0
        ? `- **运行中热更新保护:** 当前仍有运行中的一线员工任务 ${state.activeDevRun.inFlightWorkerDispatchIds.map((id) => `\`${id}\``).join(', ')}（rev ${state.activeDevRun.appliedRevision}）。请勿中断它们；保存 \`.orca/orchestration.json\` 会在当前批次全部返回后自动生效。`
        : '- 团队配置变更保存后会立即生效，无需重启。'
    )
  } else {
    sections.push(
      '',
      '## 开发模式职责（Dev Mode — Leader 统筹与逐棒验收）',
      '- 根据下方一线员工的工具、模型与职责自由拆解任务并派发，无需等待固定模板；若项目配置了参考步骤，可作为执行脉络。',
      '- **逐棒验收:** 每次一线员工返回结果后，由你亲自核查产出并决定下一棒派发或收口；仅在真正阻塞或最终交付时向用户汇报。'
    )
    if (state.activeDevRun) {
      sections.push(
        `- 当前 Dev Run: \`${state.activeDevRun.runId}\` (applied rev ${state.activeDevRun.appliedRevision}, step index ${state.activeDevRun.currentStepIndex}, awaitingLeaderReview=${state.activeDevRun.awaitingDictatorReview})`
      )
      if (state.pendingHotReload) {
        const inFlightList = state.activeDevRun.inFlightWorkerDispatchIds
          .map((id) => `\`${id}\``)
          .join(', ')
        sections.push(
          `- **待生效热更新:** 新配置 rev ${state.latestConfigRevision} 已排队，将在当前运行中的一线员工任务 (${inFlightList}) 全部返回后自动生效。`
        )
      }
    }
  }

  return sections.join('\n')
}

export function buildDictatorModePrompt(
  args:
    | BuildLeaderContextPromptInput
    | {
        repoPath: string
        state: PersonalRepoModeState
        slots: readonly AgentSlotInput[]
        repoConfig: RepoOrchestrationConfig | null
      }
): string {
  if ('effectiveRoster' in args) {
    return buildLeaderContextPrompt(args)
  }
  const effectiveRoster = resolveEffectiveOrchestrationRoster(args.repoConfig, args.slots)
  return buildLeaderContextPrompt({
    repoPath: args.repoPath,
    state: args.state,
    effectiveRoster
  })
}
