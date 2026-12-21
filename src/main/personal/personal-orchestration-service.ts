import { resolve } from 'node:path'
import {
  DEFAULT_AGENT_SLOTS,
  normalizeAgentSlots,
  type AgentSlot
} from '../../shared/personal/agent-slots'
import {
  bumpRepoOrchestrationRevision,
  createStarterRepoOrchestrationConfig,
  validateRepoConfigAgainstSlots,
  type RepoOrchestrationConfig
} from '../../shared/personal/repo-orchestration-config'
import {
  buildDictatorModePrompt,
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
  normalizeRepoPath,
  readRepoConfigFromDisk,
  resolveRepoOrchestrationConfigPath,
  writeRepoConfigToDisk
} from './personal-orchestration-storage'

export { resolveRepoOrchestrationConfigPath }

export type PersonalRepoOrchestrationSnapshot = {
  repoPath: string
  configPath: string
  config: RepoOrchestrationConfig | null
  parseError: string | null
  rosterIssues: string[]
  state: PersonalRepoModeState
  dictatorPrompt: string
}

export type SaveRepoConfigDraft = Omit<
  RepoOrchestrationConfig,
  'schemaVersion' | 'revision' | 'updatedAt'
>

export class PersonalOrchestrationService {
  private readonly statesByRepo = new Map<string, PersonalRepoModeState>()
  private readonly repoByInFlightDispatch = new Map<string, string>()
  private readonly listeners = new Set<(repoPath: string, state: PersonalRepoModeState) => void>()

  onStateChanged(listener: (repoPath: string, state: PersonalRepoModeState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emitStateChanged(repoPath: string, state: PersonalRepoModeState): void {
    for (const listener of this.listeners) {
      try {
        listener(repoPath, state)
      } catch {
        // Keep listener errors isolated from orchestration state transitions.
      }
    }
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

  private buildSnapshot(
    repoPath: string,
    slotsInput: readonly AgentSlot[] | undefined
  ): PersonalRepoOrchestrationSnapshot {
    const slots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    const { configPath, config, parseError } = readRepoConfigFromDisk(repoPath)
    const state = this.ensureState(repoPath, config?.revision ?? 0)
    const rosterIssues = config ? validateRepoConfigAgainstSlots(config, slots) : []
    const dictatorPrompt = buildDictatorModePrompt({ repoPath, state, slots, repoConfig: config })
    return { repoPath, configPath, config, parseError, rosterIssues, state, dictatorPrompt }
  }

  getRepoSnapshot(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    return this.buildSnapshot(normalizeRepoPath(rawRepoPath), slotsInput)
  }

  setMode(
    rawRepoPath: string,
    mode: PersonalWorkMode,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const { config } = readRepoConfigFromDisk(repoPath)
    const next = switchPersonalMode(this.ensureState(repoPath, config?.revision ?? 0), mode)
    this.statesByRepo.set(repoPath, next)
    this.emitStateChanged(repoPath, next)
    return this.buildSnapshot(repoPath, slotsInput)
  }

  initRepoConfig(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const slots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    const { config: existing, configPath, parseError } = readRepoConfigFromDisk(repoPath)
    if (parseError) {
      throw new Error(
        `Refusing to overwrite malformed ${configPath}: ${parseError}. Fix or save a valid config explicitly.`
      )
    }
    const nextConfig = existing ?? createStarterRepoOrchestrationConfig(slots)
    writeRepoConfigToDisk(repoPath, nextConfig)
    const nextState = notifyRepoConfigSaved(
      this.ensureState(repoPath, nextConfig.revision),
      nextConfig.revision
    )
    this.statesByRepo.set(repoPath, nextState)
    this.emitStateChanged(repoPath, nextState)
    return this.buildSnapshot(repoPath, slots)
  }

  saveRepoConfig(
    rawRepoPath: string,
    draft: SaveRepoConfigDraft,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const slots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    const { config: existing } = readRepoConfigFromDisk(repoPath)
    const current = this.ensureState(repoPath, existing?.revision ?? 0)
    const nextConfig = bumpRepoOrchestrationRevision(
      existing,
      draft,
      new Date().toISOString(),
      current.latestConfigRevision
    )
    const rosterIssues = validateRepoConfigAgainstSlots(nextConfig, slots)
    if (rosterIssues.length > 0) {
      throw new Error(`Invalid roster binding: ${rosterIssues.join(' ')}`)
    }
    writeRepoConfigToDisk(repoPath, nextConfig)
    const nextState = notifyRepoConfigSaved(current, nextConfig.revision)
    this.statesByRepo.set(repoPath, nextState)
    this.emitStateChanged(repoPath, nextState)
    return this.buildSnapshot(repoPath, slots)
  }

  startDevRun(
    rawRepoPath: string,
    runId: string,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const slots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
    const { config, parseError } = readRepoConfigFromDisk(repoPath)
    if (!config) {
      throw new Error(
        parseError
          ? `Invalid .orca/orchestration.json: ${parseError}`
          : 'Create and save .orca/orchestration.json in Create Mode before starting Dev Mode.'
      )
    }
    const rosterIssues = validateRepoConfigAgainstSlots(config, slots)
    if (rosterIssues.length > 0) {
      throw new Error(
        `Cannot start Dev Mode with mismatched Agent Slots: ${rosterIssues.join(' ')}`
      )
    }
    const nextState = startDevModeRun(
      this.ensureState(repoPath, config.revision),
      runId,
      config.revision
    )
    this.statesByRepo.set(repoPath, nextState)
    this.emitStateChanged(repoPath, nextState)
    return this.buildSnapshot(repoPath, slots)
  }

  /** Pre-check before creating a worker dispatch row so concurrent batons fail cleanly with no DB leak. */
  assertBatonDispatchAllowed(rawRepoPath: string): void {
    const inFlight = this.statesByRepo.get(resolve(rawRepoPath))?.activeDevRun
      ?.inFlightWorkerDispatchId
    if (inFlight) {
      throw new Error(
        `Cannot dispatch a new baton while Layer 2 worker ${inFlight} is still in-flight.`
      )
    }
  }

  /** Production hook invoked by local-worker-start when a Layer 2 worker is dispatched for a repo. */
  recordBatonDispatchedIfActive(rawRepoPath: string, dispatchId: string): boolean {
    const repoPath = resolve(rawRepoPath)
    const current = this.statesByRepo.get(repoPath)
    if (!current?.activeDevRun) {
      return false
    }
    const nextState = recordWorkerBatonDispatched(current, dispatchId)
    this.statesByRepo.set(repoPath, nextState)
    if (nextState.activeDevRun?.inFlightWorkerDispatchId === dispatchId) {
      this.repoByInFlightDispatch.set(dispatchId, repoPath)
    }
    this.emitStateChanged(repoPath, nextState)
    return true
  }

  /** Releases an in-flight baton if worker-start fails before handing off to the worker. */
  cancelInFlightBaton(dispatchId: string): boolean {
    const repoPath = this.repoByInFlightDispatch.get(dispatchId)
    if (!repoPath) {
      return false
    }
    this.repoByInFlightDispatch.delete(dispatchId)
    const current = this.statesByRepo.get(repoPath)
    if (!current) {
      return false
    }
    const nextState = cancelInFlightWorkerBaton(current, dispatchId)
    this.statesByRepo.set(repoPath, nextState)
    this.emitStateChanged(repoPath, nextState)
    return true
  }

  recordBatonDispatched(
    rawRepoPath: string,
    dispatchId: string,
    stepIndex?: number,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const { config } = readRepoConfigFromDisk(repoPath)
    const nextState = recordWorkerBatonDispatched(
      this.ensureState(repoPath, config?.revision ?? 0),
      dispatchId,
      stepIndex
    )
    this.statesByRepo.set(repoPath, nextState)
    if (nextState.activeDevRun?.inFlightWorkerDispatchId === dispatchId) {
      this.repoByInFlightDispatch.set(dispatchId, repoPath)
    }
    this.emitStateChanged(repoPath, nextState)
    return this.buildSnapshot(repoPath, slotsInput)
  }

  /** Called automatically when a Layer 2 worker delivers `worker_done` back to the Layer 1 Dictator. */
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
    this.statesByRepo.set(repoPath, result.state)
    this.emitStateChanged(repoPath, result.state)
    return { repoPath, hotReloadedToRevision: result.hotReloadedToRevision }
  }

  finishDevRun(
    rawRepoPath: string,
    slotsInput?: readonly AgentSlot[]
  ): PersonalRepoOrchestrationSnapshot {
    const repoPath = normalizeRepoPath(rawRepoPath)
    const { config } = readRepoConfigFromDisk(repoPath)
    const current = this.ensureState(repoPath, config?.revision ?? 0)
    const inFlight = current.activeDevRun?.inFlightWorkerDispatchId
    if (inFlight) {
      this.repoByInFlightDispatch.delete(inFlight)
    }
    const nextState = finishDevModeRun(current)
    this.statesByRepo.set(repoPath, nextState)
    this.emitStateChanged(repoPath, nextState)
    return this.buildSnapshot(repoPath, slotsInput)
  }
}

export const personalOrchestrationService = new PersonalOrchestrationService()
