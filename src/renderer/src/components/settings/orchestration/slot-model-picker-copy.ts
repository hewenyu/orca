import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { readHostModelCatalogSnapshot } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import type { AgentSessionUnavailable } from '../../../../../shared/agent-session/failures/agent-session-availability'
import type { AgentSessionModelOption } from '../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import {
  PERSONAL_HARNESS_CATALOG,
  toOrcaAgentId,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'
import {
  HARNESS_MODEL_CATALOG_LAUNCH,
  LOCAL_HARNESS_CATALOG_TARGET,
  type HarnessCatalogModel
} from './use-harness-model-catalog'

export function formatSlotModelLabel(
  slot: NormalizedAgentSlot,
  liveModels?: readonly Pick<AgentSessionModelOption, 'id' | 'label'>[],
  t: Translate = translate
): string {
  const model = slot.launchConfig?.model?.trim()
  if (!model) {
    return t('settings.personalOrchestration.model.followDefaultShort', 'Follow default model')
  }
  const liveMatch = liveModels?.find((entry) => entry.id === model)
  if (liveMatch?.label) {
    return liveMatch.label
  }
  const snapshot = readHostModelCatalogSnapshot(
    LOCAL_HARNESS_CATALOG_TARGET,
    toOrcaAgentId(slot.harness),
    HARNESS_MODEL_CATALOG_LAUNCH
  )
  if (snapshot && snapshot.origin !== 'unknown') {
    const snapshotMatch = snapshot.models.find((entry) => entry.id === model)
    if (snapshotMatch?.label) {
      return snapshotMatch.label
    }
  }
  return slot.launchConfig?.modelLabel?.trim() || model
}

export function formatModelDescription(
  model: HarnessCatalogModel,
  t: Translate = translate
): string | undefined {
  const parts = [
    model.isDefault ? t('settings.personalOrchestration.model.tagDefault', 'Default') : null,
    model.legacy ? t('settings.personalOrchestration.model.tagLegacy', 'Legacy') : null,
    model.description || (model.id !== model.label ? model.id : null)
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : undefined
}

export function formatCatalogHelper(
  args: {
    harness: PersonalHarnessId
    loading: boolean
    refreshing: boolean
    unavailable: AgentSessionUnavailable | null
    origin: 'unknown' | 'live-session' | 'probe'
    modelCount: number
  },
  t: Translate = translate
): { text: string; tone: 'muted' | 'warning' } | null {
  const { displayName, cliCommand } = PERSONAL_HARNESS_CATALOG[args.harness]
  if (args.loading) {
    return {
      text: t(
        'settings.personalOrchestration.model.loadingModels',
        'Loading available models for {{harness}}…',
        { harness: displayName }
      ),
      tone: 'muted'
    }
  }
  if (args.refreshing) {
    return {
      text: t(
        'settings.personalOrchestration.model.refreshingModels',
        'Refreshing available models for {{harness}}…',
        { harness: displayName }
      ),
      tone: 'muted'
    }
  }
  if (args.unavailable) {
    const text =
      args.unavailable.reason === 'cliMissing'
        ? t(
            'settings.personalOrchestration.model.cliMissing',
            '{{cli}} CLI was not found. Install it and click refresh to load available models.',
            { cli: cliCommand }
          )
        : args.unavailable.reason === 'notSignedIn'
          ? t(
              'settings.personalOrchestration.model.notSignedIn',
              'Not signed in to {{harness}}. Sign in and click refresh to load available models.',
              { harness: displayName }
            )
          : t(
              'settings.personalOrchestration.model.cliFailed',
              'Could not run {{cli}}. Check your installation or command configuration, then refresh to retry.',
              { cli: cliCommand }
            )
    return { text, tone: 'warning' }
  }
  if (args.modelCount === 0 && args.origin === 'unknown') {
    return {
      text: t(
        'settings.personalOrchestration.model.noModelsFound',
        'No available models found for {{harness}} yet. Click refresh to retry, or use the default / custom model.',
        { harness: displayName }
      ),
      tone: 'muted'
    }
  }
  return null
}
