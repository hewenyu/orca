import {
  DEFAULT_AGENT_SLOTS,
  normalizeAgentSlots,
  type AgentSlotInput
} from '../../shared/personal/agent-slots'
import {
  bumpRepoOrchestrationRevision,
  createDefaultRepoOrchestrationConfig,
  resolveEffectiveOrchestrationRoster,
  validateRepoConfigAgainstSlots,
  type EffectiveOrchestrationRoster,
  type RepoOrchestrationConfig,
  type RepoOrchestrationConfigDraft,
  type RepoWorkflowStep
} from '../../shared/personal/repo-orchestration-config'
import {
  buildLeaderContextPrompt,
  createInitialPersonalRepoModeState,
  type PersonalRepoModeState
} from '../../shared/personal/personal-mode-state'
import { readRepoConfigFromDisk, writeRepoConfigToDisk } from './personal-orchestration-storage'

export type PersonalRepoOrchestrationSnapshot = {
  repoPath: string
  configPath: string
  config: RepoOrchestrationConfig | null
  hasProjectOverride: boolean
  effectiveRoster: EffectiveOrchestrationRoster
  parseError: string | null
  rosterIssues: string[]
  state: PersonalRepoModeState
  leaderPrompt: string
  /** @deprecated Alias of `leaderPrompt` for backward compatibility. */
  dictatorPrompt: string
}

export type SaveRepoConfigDraft = RepoOrchestrationConfigDraft

export type SaveRepoSlotsInput = {
  slots: readonly AgentSlotInput[]
  workflow?: readonly RepoWorkflowStep[]
}

export function buildPersonalRepoSnapshot(
  repoPath: string,
  state: PersonalRepoModeState,
  slotsInput?: readonly AgentSlotInput[]
): PersonalRepoOrchestrationSnapshot {
  const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
  const { configPath, config, parseError } = readRepoConfigFromDisk(repoPath, globalSlots)
  const effectiveRoster = resolveEffectiveOrchestrationRoster(config, globalSlots)
  const rosterIssues = config ? validateRepoConfigAgainstSlots(config, globalSlots) : []
  const leaderPrompt = buildLeaderContextPrompt({ repoPath, state, effectiveRoster })
  return {
    repoPath,
    configPath,
    config,
    hasProjectOverride: config !== null,
    effectiveRoster,
    parseError,
    rosterIssues,
    state,
    leaderPrompt,
    dictatorPrompt: leaderPrompt
  }
}

export function resetRepoModeState(
  repoPath: string,
  existing: PersonalRepoModeState | undefined
): PersonalRepoModeState {
  if (!existing) {
    return createInitialPersonalRepoModeState(repoPath, 0)
  }
  return {
    ...existing,
    latestConfigRevision: 0,
    pendingHotReload: false,
    ...(existing.activeDevRun
      ? {
          activeDevRun: {
            ...existing.activeDevRun,
            appliedRevision:
              existing.activeDevRun.inFlightWorkerDispatchIds.length > 0
                ? existing.activeDevRun.appliedRevision
                : 0
          }
        }
      : {})
  }
}

export function resolveEffectiveRosterForPath(
  canonicalRepoPath: string,
  slotsInput?: readonly AgentSlotInput[]
): EffectiveOrchestrationRoster {
  const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
  const config = canonicalRepoPath
    ? readRepoConfigFromDisk(canonicalRepoPath, globalSlots).config
    : null
  return resolveEffectiveOrchestrationRoster(config, globalSlots)
}

export function buildLeaderPromptForPath(
  canonicalRepoPath: string,
  ensureState: (repoPath: string, diskRevision: number) => PersonalRepoModeState,
  slotsInput?: readonly AgentSlotInput[]
): string {
  const globalSlots = normalizeAgentSlots(slotsInput ?? DEFAULT_AGENT_SLOTS)
  if (!canonicalRepoPath) {
    return buildLeaderContextPrompt({
      repoPath: '(workspace)',
      state: createInitialPersonalRepoModeState('(workspace)', 0),
      effectiveRoster: resolveEffectiveOrchestrationRoster(null, globalSlots)
    })
  }
  const { config } = readRepoConfigFromDisk(canonicalRepoPath, globalSlots)
  return buildLeaderContextPrompt({
    repoPath: canonicalRepoPath,
    state: ensureState(canonicalRepoPath, config?.revision ?? 0),
    effectiveRoster: resolveEffectiveOrchestrationRoster(config, globalSlots)
  })
}

export function initRepoConfigOnDisk(
  repoPath: string,
  globalSlots: readonly AgentSlotInput[]
): RepoOrchestrationConfig {
  const { config: existing, configPath, parseError } = readRepoConfigFromDisk(repoPath, globalSlots)
  if (parseError) {
    throw new Error(
      `Refusing to overwrite malformed ${configPath}: ${parseError}. Fix or save a valid config explicitly.`
    )
  }
  const nextConfig = existing ?? createDefaultRepoOrchestrationConfig(globalSlots)
  writeRepoConfigToDisk(repoPath, nextConfig)
  return nextConfig
}

export function saveRepoConfigOnDisk(
  repoPath: string,
  draft: SaveRepoConfigDraft,
  existing: RepoOrchestrationConfig | null,
  minBaseRevision: number,
  globalSlots: readonly AgentSlotInput[]
): RepoOrchestrationConfig {
  const nextConfig = bumpRepoOrchestrationRevision(
    existing,
    draft,
    new Date().toISOString(),
    minBaseRevision,
    globalSlots
  )
  const rosterIssues = validateRepoConfigAgainstSlots(nextConfig, globalSlots)
  if (rosterIssues.length > 0) {
    throw new Error(`Invalid roster binding: ${rosterIssues.join(' ')}`)
  }
  writeRepoConfigToDisk(repoPath, nextConfig)
  return nextConfig
}
