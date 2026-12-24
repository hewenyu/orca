import {
  DEFAULT_AGENT_SLOTS,
  normalizeAgentSlots,
  type AgentSlotInput
} from '../../shared/personal/agent-slots'
import {
  validateRepoConfigAgainstSlots,
  type EffectiveOrchestrationRoster
} from '../../shared/personal/repo-orchestration-config'
import {
  cancelInFlightWorkerBaton,
  completeWorkerBatonReturn,
  createInitialPersonalRepoModeState,
  finishDevModeRun,
  notifyRepoConfigSaved,
  recordWorkerBatonDispatched,
  startDevModeRun,
  switchPersonalMode,
  type PersonalRepoModeState,
  type PersonalWorkMode
} from '../../shared/personal/personal-mode-state'
import {
  buildLeaderPromptForPath,
  buildPersonalRepoSnapshot,
  initRepoConfigOnDisk,
  resetRepoModeState,
  resolveEffectiveRosterForPath,
  saveRepoConfigOnDisk,
  type PersonalRepoOrchestrationSnapshot,
  type SaveRepoConfigDraft,
  type SaveRepoSlotsInput
} from './personal-orchestration-snapshot'
import {
  canonicalizeRepoPath,
  deleteRepoOrchestrationConfig,
  normalizeRepoPath,
  readRepoConfigFromDisk,
  resolveRepoOrchestrationConfigPath
} from './personal-orchestration-storage'

export {
  resolveRepoOrchestrationConfigPath,
  type PersonalRepoOrchestrationSnapshot,
  type SaveRepoConfigDraft,
  type SaveRepoSlotsInput
}

export class PersonalOrchestrationService {
  private readonly statesByRepo = new Map<string, PersonalRepoModeState>()
  private readonly repoByInFlightDispatch = new Map<string, string>()
  private readonly listeners = new Set<(repoPath: string, state: PersonalRepoModeState) => void>()

  onStateChanged(listener: (repoPath: string, state: PersonalRepoModeState) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private commitState(repoPath: string, state: PersonalRepoModeState): PersonalRepoModeState {
    this.statesByRepo.set(repoPath, state)
    for (const listener of this.listeners) {
      try {
        listener(repoPath, state)
      } catch {}
    }
    return state
  }

  private ensureState(repoPath: string, diskRevision: number): PersonalRepoModeState {
    const existing = this.statesByRepo.get(repoPath)
    if (!existing) {
      const initial = createInitialPersonalRepoModeState(repoPath, diskRevision)
      this.statesByRepo.set(repoPath, initial)
      return initial
    }
    if (diskRevision > existing.latestConfigRevision) {
      const synced = notifyRepoConfigSaved(existing, diskRevision)
      this.statesByRepo.set(repoPath, synced)
      return synced
    }
    return existing
  }

  private loadRepo(rawRepoPath: string, slotsInput?: readonly AgentSlotInput[]) {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    return { repoPath, globalSlots, ...readRepoConfigFromDisk(repoPath, globalSlots) }
  }

  private buildSnapshot(
    repoPath: string,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    const { config } = readRepoConfigFromDisk(repoPath, globalSlots)
    return buildPersonalRepoSnapshot(
      repoPath,
      this.ensureState(repoPath, config?.revision ?? 0),
      globalSlots
    )
  }

  private clearInFlight(state: PersonalRepoModeState): void {
    for (const id of state.activeDevRun?.inFlightWorkerDispatchIds ?? []) {
      this.repoByInFlightDispatch.delete(id)
    }
  }

  private trackIfInFlight(
    repoPath: string,
    dispatchId: string,
    state: PersonalRepoModeState
  ): void {
    if (state.activeDevRun?.inFlightWorkerDispatchIds.includes(dispatchId)) {
      this.repoByInFlightDispatch.set(dispatchId, repoPath)
    }
  }

  getRepoSnapshot(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    return this.buildSnapshot(normalizeRepoPath(rawRepoPath), slotsInput)
  }

  getEffectiveRoster(
    rawRepoPath: string | null | undefined,
    slotsInput?: readonly AgentSlotInput[]
  ): EffectiveOrchestrationRoster {
    return resolveEffectiveRosterForPath(
      rawRepoPath?.trim() ? canonicalizeRepoPath(rawRepoPath) : '',
      slotsInput
    )
  }

  getLeaderPromptForRepo(
    rawRepoPath: string | null | undefined,
    slotsInput?: readonly AgentSlotInput[]
  ): string {
    return buildLeaderPromptForPath(
      rawRepoPath?.trim() ? canonicalizeRepoPath(rawRepoPath) : '',
      (repoPath, revision) => this.ensureState(repoPath, revision),
      slotsInput
    )
  }

  setMode(
    rawRepoPath: string,
    mode: PersonalWorkMode,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const { repoPath, globalSlots, config } = this.loadRepo(rawRepoPath, slotsInput)
    this.commitState(
      repoPath,
      switchPersonalMode(this.ensureState(repoPath, config?.revision ?? 0), mode)
    )
    return this.buildSnapshot(repoPath, globalSlots)
  }

  initRepoConfig(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    const nextConfig = initRepoConfigOnDisk(repoPath, globalSlots)
    this.commitState(
      repoPath,
      notifyRepoConfigSaved(this.ensureState(repoPath, nextConfig.revision), nextConfig.revision)
    )
    return this.buildSnapshot(repoPath, globalSlots)
  }

  saveRepoConfig(
    rawRepoPath: string,
    draft: SaveRepoConfigDraft,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const { repoPath, globalSlots, config: existing } = this.loadRepo(rawRepoPath, slotsInput)
    const current = this.ensureState(repoPath, existing?.revision ?? 0)
    const nextConfig = saveRepoConfigOnDisk(
      repoPath,
      draft,
      existing,
      current.latestConfigRevision,
      globalSlots
    )
    this.commitState(repoPath, notifyRepoConfigSaved(current, nextConfig.revision))
    return this.buildSnapshot(repoPath, globalSlots)
  }

  saveRepoSlots(
    rawRepoPath: string,
    input: SaveRepoSlotsInput,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    return this.saveRepoConfig(
      rawRepoPath,
      {
        slots: normalizeAgentSlots(input.slots),
        ...(input.workflow ? { workflow: input.workflow } : {})
      },
      slotsInput
    )
  }

  resetRepoConfig(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    deleteRepoOrchestrationConfig(repoPath)
    this.commitState(repoPath, resetRepoModeState(repoPath, this.statesByRepo.get(repoPath)))
    return this.buildSnapshot(repoPath, globalSlots)
  }

  startDevRun(
    rawRepoPath: string,
    runId: string,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const { repoPath, globalSlots, config, parseError } = this.loadRepo(rawRepoPath, slotsInput)
    if (parseError) {
      throw new Error(`Invalid .orca/orchestration.json: ${parseError}`)
    }
    const rosterIssues = config ? validateRepoConfigAgainstSlots(config, globalSlots) : []
    if (rosterIssues.length > 0) {
      throw new Error(
        `Cannot start Dev Mode with invalid project config: ${rosterIssues.join(' ')}`
      )
    }
    const revision = config?.revision ?? 0
    const current = this.ensureState(repoPath, revision)
    this.clearInFlight(current)
    this.commitState(repoPath, startDevModeRun(current, runId, revision))
    return this.buildSnapshot(repoPath, globalSlots)
  }

  recordBatonDispatchedIfActive(rawRepoPath: string, dispatchId: string): boolean {
    const repoPath = canonicalizeRepoPath(rawRepoPath)
    const current = this.statesByRepo.get(repoPath)
    if (!current?.activeDevRun) {
      return false
    }
    this.trackIfInFlight(
      repoPath,
      dispatchId,
      this.commitState(repoPath, recordWorkerBatonDispatched(current, dispatchId))
    )
    return true
  }

  cancelInFlightBaton(dispatchId: string): boolean {
    const repoPath = this.repoByInFlightDispatch.get(dispatchId)
    if (!repoPath) {
      return false
    }
    this.repoByInFlightDispatch.delete(dispatchId)
    if (!this.statesByRepo.has(repoPath)) {
      return false
    }
    const { config } = readRepoConfigFromDisk(repoPath)
    this.commitState(
      repoPath,
      cancelInFlightWorkerBaton(this.ensureState(repoPath, config?.revision ?? 0), dispatchId)
    )
    return true
  }

  recordBatonDispatched(
    rawRepoPath: string,
    dispatchId: string,
    stepIndex?: number,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const { repoPath, globalSlots, config } = this.loadRepo(rawRepoPath, slotsInput)
    const nextState = this.commitState(
      repoPath,
      recordWorkerBatonDispatched(
        this.ensureState(repoPath, config?.revision ?? 0),
        dispatchId,
        stepIndex
      )
    )
    this.trackIfInFlight(repoPath, dispatchId, nextState)
    return this.buildSnapshot(repoPath, globalSlots)
  }

  notifyWorkerBatonReturned(dispatchId: string): {
    repoPath: string | null
    hotReloadedToRevision: number | null
  } {
    const repoPath = this.repoByInFlightDispatch.get(dispatchId)
    if (!repoPath) {
      return { repoPath: null, hotReloadedToRevision: null }
    }
    this.repoByInFlightDispatch.delete(dispatchId)
    const { config } = readRepoConfigFromDisk(repoPath)
    const result = completeWorkerBatonReturn(
      this.ensureState(repoPath, config?.revision ?? 0),
      dispatchId
    )
    this.commitState(repoPath, result.state)
    return { repoPath, hotReloadedToRevision: result.hotReloadedToRevision }
  }

  finishDevRun(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlotInput[]
  ): PersonalRepoOrchestrationSnapshot {
    const { repoPath, globalSlots, config } = this.loadRepo(rawRepoPath, slotsInput)
    const current = this.ensureState(repoPath, config?.revision ?? 0)
    this.clearInFlight(current)
    this.commitState(repoPath, finishDevModeRun(current))
    return this.buildSnapshot(repoPath, globalSlots)
  }
}

export const personalOrchestrationService = new PersonalOrchestrationService()
