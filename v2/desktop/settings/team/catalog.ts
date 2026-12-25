import { signal, computed, effect, untracked, cleanup } from 'nsh'
import type { AgentSessionModelOption } from '../../../../src/shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentSessionModelCatalogResult } from '../../../../src/shared/agent-session/agent-session-model-catalog-wire'
import { joinHostModelListingWait } from '../../../../src/shared/agent-session/options/model-catalog/host-model-listing-waits'
import { modelPickerSections } from '../../../../src/shared/agent-session/options/model-catalog/legacy-agent-models'
import { withoutUnprovenNewLaunchDefault } from '../../../../src/shared/agent-session/options/model-catalog/host-model-catalog-snapshot-rules'
import {
  toOrcaAgentId,
  PERSONAL_HARNESS_CATALOG,
  type PersonalHarnessId
} from '../../../../src/shared/personal/harness-catalog'
import {
  normalizeEffortValue,
  reconcileSlotEffortForModel,
  resolveSlotEffortState
} from '../../../../src/shared/personal/slot-effort'
import { isCatalog } from '../../chat/wire'
import { tr } from '../../i18n/language'
import type { Desktop } from '../../shell/desktop'
import type { Choice } from '../controls'
import type { Slot } from './roster'

export const custom = '__custom__'

export function effortLabel(value: string) {
  if (value === 'xhigh') {
    return tr('Extra high')
  }
  return tr(value.charAt(0).toUpperCase() + value.slice(1))
}

function options(
  list: Choice[],
  value: string,
  fallback: string,
  placeholder: string,
  saved?: string
) {
  const result = [{ value: '', label: tr(fallback) }, ...list]
  if (value && !list.some((entry) => entry.value === value)) {
    result.push({ value, label: saved || value })
  }
  result.push({ value: custom, label: tr(placeholder) })
  return result
}

export function launchOptions(
  app: Desktop,
  projectId: string | undefined,
  previous: Slot | undefined
) {
  const config = previous?.launchConfig
  const harness = signal<PersonalHarnessId>(previous?.harness ?? 'claude')
  const model = signal(config?.model ?? '')
  const effort = signal(normalizeEffortValue(config?.effort) ?? '')
  const customModel = signal(false)
  const customEffort = signal(false)
  const listing = signal<AgentSessionModelOption[]>([])
  const loading = signal(false)
  const failed = signal(false)
  const worktree = computed(() => {
    if (!projectId) {
      return undefined
    }
    const trees = app.catalog
      .worktrees()
      .filter((tree) => tree.repoId === projectId && !tree.isArchived)
    return (trees.find((tree) => tree.isMainWorktree) ?? trees[0])?.id
  })
  let pending: AbortController | undefined
  let leaveWait: (() => void) | undefined
  function cancel() {
    pending?.abort()
    leaveWait?.()
    leaveWait = undefined
  }
  cleanup(cancel)

  async function refresh(relist = false) {
    cancel()
    const request = new AbortController()
    pending = request
    const agent = toOrcaAgentId(harness())
    const tree = worktree()
    const params = { agent, ...(tree ? { worktree: tree } : {}) }
    loading.set(true)
    failed.set(false)
    if (!relist) {
      listing.set([])
    }
    async function read(
      options: { waitForListing?: boolean; relist?: true },
      signal?: AbortSignal
    ) {
      const result = await app.client.call(
        'agentSession.modelCatalog',
        { ...params, ...options },
        60000,
        signal
      )
      if (!isCatalog(result)) {
        throw new Error(tr('Invalid model list.'))
      }
      return tree ? result : withoutUnprovenNewLaunchDefault(result)
    }
    function receive(result: AgentSessionModelCatalogResult | null) {
      if (request.signal.aborted) {
        return
      }
      failed.set(!result)
      const waiting = !!(result?.listingInProgress || result?.waitExpired)
      if (result?.origin === 'unknown') {
        if (!waiting) {
          listing.set([])
        }
      } else if (result) {
        listing.set(result.models)
      }
      loading.set(waiting)
    }
    try {
      const result = await read(relist ? { relist: true } : {}, request.signal)
      receive(result)
      if (!request.signal.aborted && (result.listingInProgress || result.waitExpired)) {
        leaveWait = joinHostModelListingWait(
          JSON.stringify(params),
          () => read({ waitForListing: true }),
          receive,
          app.client
        )
      }
    } catch {
      receive(null)
    }
  }
  effect(() => {
    harness()
    worktree()
    untracked(() => void refresh())
  })

  const models = computed(() => {
    const sections = modelPickerSections({
      agent: toOrcaAgentId(harness()),
      models: listing(),
      current: model().trim(),
      expanded: true
    })
    return [...sections.rows, ...(sections.legacy?.rows ?? [])]
  })
  const effortState = computed(() =>
    resolveSlotEffortState({ harness: harness(), model: model(), liveModels: models() })
  )
  const label = () =>
    models().find((row) => row.id === model().trim())?.label ??
    (previous?.harness === harness() && config?.model === model().trim()
      ? config.modelLabel
      : undefined)
  const modelChoices = () =>
    options(
      models().map((item) => ({ value: item.id, label: item.label })),
      model(),
      'Follow harness default model',
      'Custom model…',
      label()
    )
  const effortChoices = () =>
    options(
      effortState().choices.map((item) => ({ value: item.value, label: effortLabel(item.value) })),
      effort(),
      'Follow default effort',
      'Custom effort…',
      effortLabel(effort())
    )
  const effortHint = () => {
    const status = effortState().status
    if (status === 'leveled') {
      return tr('This model identifier already encodes the reasoning effort.')
    }
    if (status === 'unsupported') {
      return tr('This model does not support adjusting reasoning effort.')
    }
    return ''
  }
  const modelHint = () => {
    if (loading()) {
      return tr('Loading available models…')
    }
    if (failed() && models().length) {
      return tr('Could not refresh models. Showing the last available list.')
    }
    if (!models().length) {
      return tr(
        'No available models found for {{harness}} yet. Click refresh to retry, or use the default / custom model.',
        { harness: PERSONAL_HARNESS_CATALOG[harness()].displayName }
      )
    }
    if (model() && !customModel() && !models().some((item) => item.id === model())) {
      return tr('Currently saved (not in current list)')
    }
    return ''
  }
  function changeModel(value: string) {
    if (value !== model()) {
      effort.set(
        reconcileSlotEffortForModel({
          harness: harness(),
          nextModel: value,
          currentEffort: effort(),
          liveModels: models()
        }) ?? ''
      )
      customEffort.set(false)
    }
    model.set(value)
  }
  function selectModel(value: string) {
    customModel.set(value === custom)
    if (value !== custom) {
      changeModel(value)
    }
  }
  function selectEffort(value: string) {
    customEffort.set(value === custom)
    if (value !== custom) {
      effort.set(value)
    }
  }
  function selectHarness(value: PersonalHarnessId) {
    harness.set(value)
    customModel.set(false)
    customEffort.set(false)
    effort.set('')
    model.set('')
  }
  return {
    harness,
    model,
    effort,
    modelChoices,
    effortChoices,
    modelHint,
    effortHint,
    label,
    loading,
    refresh,
    selectHarness,
    selectModel,
    selectEffort,
    changeModel,
    customModel,
    customEffort
  }
}
