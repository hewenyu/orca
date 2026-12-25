import {
  findCatalogModel,
  findCatalogOption,
  getAgentSessionOptionLaunchCatalog
} from '../agent-session/options/agent-session-option-catalog'
import { isAntigravityLeveledModel } from '../agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { orderEffortLevels } from '../agent-session/options/view/effort-level-order'
import { toOrcaAgentId, type PersonalHarnessId } from './harness-catalog'
import type { AgentSessionModelOption } from '../agent-session/options/model-catalog/agent-session-model-option'

type EffortChoice = {
  value: string
  label: string
  description?: string
}

type ResolvedSlotEffortState =
  | { status: 'leveled'; choices: readonly EffortChoice[]; defaultEffort?: string }
  | { status: 'unsupported'; choices: readonly EffortChoice[]; defaultEffort?: string }
  | { status: 'supported'; choices: readonly EffortChoice[]; defaultEffort?: string }

export function normalizeEffortValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed || trimmed.toLowerCase() === 'default') {
    return undefined
  }
  return trimmed
}

function resolveMatchedLiveModel(
  model: string | undefined,
  liveModels: readonly AgentSessionModelOption[]
): AgentSessionModelOption | undefined {
  return model
    ? liveModels.find((entry) => entry.id === model)
    : liveModels.find((entry) => entry.isDefault)
}

function resolveCatalogFallbackEfforts(
  harness: PersonalHarnessId,
  model: string | undefined
): ResolvedSlotEffortState {
  const launchCatalog = getAgentSessionOptionLaunchCatalog(toOrcaAgentId(harness))
  if (!launchCatalog) {
    return { status: 'unsupported', choices: [] }
  }
  const staticModel = model ? findCatalogModel(launchCatalog, model) : undefined
  const option = staticModel
    ? findCatalogOption(staticModel, 'effort')
    : launchCatalog.unknownModelOptions?.find((item) => item.id === 'effort')
  if (!option || option.kind.type !== 'select') {
    return { status: 'unsupported', choices: [] }
  }
  const choices = orderEffortLevels(
    option.kind.choices.filter((choice) => choice.value.toLowerCase() !== 'default')
  )
  return choices.length > 0 || !staticModel
    ? {
        status: 'supported',
        choices,
        defaultEffort: normalizeEffortValue(option.kind.defaultValue)
      }
    : { status: 'unsupported', choices: [] }
}

export function resolveSlotEffortState(args: {
  harness: PersonalHarnessId
  model: string | undefined
  liveModels: readonly AgentSessionModelOption[]
}): ResolvedSlotEffortState {
  const trimmedModel = args.model?.trim() || undefined
  const agent = toOrcaAgentId(args.harness)
  if (trimmedModel && isAntigravityLeveledModel(agent, trimmedModel)) {
    return { status: 'leveled', choices: [] }
  }
  const matchedLive = resolveMatchedLiveModel(trimmedModel, args.liveModels)
  if (matchedLive) {
    const liveChoices = orderEffortLevels(
      matchedLive.efforts.filter((choice) => choice.value.toLowerCase() !== 'default')
    )
    if (liveChoices.length > 0) {
      return {
        status: 'supported',
        choices: liveChoices,
        defaultEffort: normalizeEffortValue(matchedLive.defaultEffort)
      }
    }
    if (matchedLive.effortsKnown !== false) {
      return { status: 'unsupported', choices: [] }
    }
  }
  const fallback = resolveCatalogFallbackEfforts(args.harness, trimmedModel)
  return {
    ...fallback,
    defaultEffort: normalizeEffortValue(matchedLive?.defaultEffort) ?? fallback.defaultEffort
  }
}

export function reconcileSlotEffortForModel(args: {
  harness: PersonalHarnessId
  nextModel: string | undefined
  currentEffort: string | undefined
  liveModels?: readonly AgentSessionModelOption[]
}): string | undefined {
  const effort = normalizeEffortValue(args.currentEffort)
  if (!effort) {
    return undefined
  }
  const trimmedModel = args.nextModel?.trim() || undefined
  const agent = toOrcaAgentId(args.harness)
  if (trimmedModel && isAntigravityLeveledModel(agent, trimmedModel)) {
    return undefined
  }
  const matchedLive = args.liveModels
    ? resolveMatchedLiveModel(trimmedModel, args.liveModels)
    : undefined
  if (matchedLive) {
    if (matchedLive.efforts.length > 0) {
      return matchedLive.efforts.some((choice) => choice.value === effort) ? effort : undefined
    }
    if (matchedLive.effortsKnown !== false) {
      return undefined
    }
  }
  if (trimmedModel) {
    const launchCatalog = getAgentSessionOptionLaunchCatalog(agent)
    const staticModel = launchCatalog ? findCatalogModel(launchCatalog, trimmedModel) : undefined
    if (staticModel) {
      const effortOption = findCatalogOption(staticModel, 'effort')
      if (!effortOption || effortOption.kind.type !== 'select') {
        return undefined
      }
      return effortOption.kind.choices.some((choice) => choice.value === effort)
        ? effort
        : undefined
    }
  }
  return effort
}
