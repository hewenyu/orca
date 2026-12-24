import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  findCatalogModel,
  findCatalogOption,
  getAgentSessionOptionLaunchCatalog
} from '../../../../../shared/agent-session/options/agent-session-option-catalog'
import { isAntigravityLeveledModel } from '../../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { orderEffortLevels } from '../../../../../shared/agent-session/options/view/effort-level-order'
import { toOrcaAgentId, type PersonalHarnessId } from '../../../../../shared/personal/agent-slots'
import {
  useHarnessModelCatalog,
  type HarnessCatalogModel,
  type UseHarnessModelCatalogResult
} from './use-harness-model-catalog'

const DEFAULT_EFFORT_VALUE = '__default__'

type EffortChoice = {
  value: string
  label: string
  description?: string
}

type ResolvedSlotEffortState =
  | { status: 'leveled'; choices: readonly EffortChoice[]; defaultEffort?: string }
  | { status: 'unsupported'; choices: readonly EffortChoice[]; defaultEffort?: string }
  | { status: 'supported'; choices: readonly EffortChoice[]; defaultEffort?: string }

function normalizeEffortValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed || trimmed.toLowerCase() === 'default') {
    return undefined
  }
  return trimmed
}

export function formatSlotEffortLabel(
  effort: string | undefined,
  t: Translate = translate
): string {
  const normalized = normalizeEffortValue(effort)
  if (!normalized) {
    return t('settings.personalOrchestration.effort.followDefault', 'Follow default effort')
  }
  switch (normalized.toLowerCase()) {
    case 'none':
      return t('settings.personalOrchestration.effort.levels.none', 'None')
    case 'off':
      return t('settings.personalOrchestration.effort.levels.off', 'Off')
    case 'minimal':
      return t('settings.personalOrchestration.effort.levels.minimal', 'Minimal')
    case 'low':
      return t('settings.personalOrchestration.effort.levels.low', 'Low')
    case 'medium':
      return t('settings.personalOrchestration.effort.levels.medium', 'Medium')
    case 'high':
      return t('settings.personalOrchestration.effort.levels.high', 'High')
    case 'xhigh':
      return t('settings.personalOrchestration.effort.levels.xhigh', 'Extra high')
    case 'max':
      return t('settings.personalOrchestration.effort.levels.max', 'Max')
    case 'ultra':
      return t('settings.personalOrchestration.effort.levels.ultra', 'Ultra')
    case 'persistent':
      return t('settings.personalOrchestration.effort.levels.persistent', 'Persistent')
    default:
      return normalized
  }
}

function resolveMatchedLiveModel(
  model: string | undefined,
  liveModels: readonly HarnessCatalogModel[]
): HarnessCatalogModel | undefined {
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

function resolveSlotEffortState(args: {
  harness: PersonalHarnessId
  model: string | undefined
  liveModels: readonly HarnessCatalogModel[]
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
  liveModels?: readonly HarnessCatalogModel[]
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

type SlotEffortPickerProps = {
  id?: string
  harness: PersonalHarnessId
  model: string | undefined
  value: string | undefined
  disabled?: boolean
  catalog?: Pick<UseHarnessModelCatalogResult, 'models' | 'loading' | 'refreshing'>
  onChange: (nextEffort: string | undefined) => void
}

function SlotEffortPickerBody({
  id,
  harness,
  model,
  value,
  disabled = false,
  catalog,
  onChange
}: Omit<SlotEffortPickerProps, 'catalog'> & {
  catalog: Pick<UseHarnessModelCatalogResult, 'models' | 'loading' | 'refreshing'>
}): React.JSX.Element {
  const t = useTranslate()
  const normalizedValue = normalizeEffortValue(value)
  const resolved = resolveSlotEffortState({ harness, model, liveModels: catalog.models })
  const isDisabledState = resolved.status === 'leveled' || resolved.status === 'unsupported'
  const showPreservedOption =
    Boolean(normalizedValue) && !resolved.choices.some((choice) => choice.value === normalizedValue)
  const selectValue = normalizedValue ?? DEFAULT_EFFORT_VALUE
  const followDefaultLabel = t(
    'settings.personalOrchestration.effort.followDefault',
    'Follow default effort'
  )
  const defaultDescription = resolved.defaultEffort
    ? t('settings.personalOrchestration.effort.currentDefault', 'Current default: {{effort}}', {
        effort: formatSlotEffortLabel(resolved.defaultEffort, t)
      })
    : t(
        'settings.personalOrchestration.effort.useModelDefault',
        'Use the model’s default reasoning effort'
      )
  const preservedDescription = catalog.loading
    ? t('settings.personalOrchestration.effort.loading', 'Loading available reasoning efforts…')
    : catalog.refreshing
      ? t(
          'settings.personalOrchestration.effort.refreshing',
          'Refreshing available reasoning efforts…'
        )
      : t(
          'settings.personalOrchestration.effort.savedNotInList',
          'Currently saved (not in current list)'
        )
  const helperText =
    resolved.status === 'leveled'
      ? t(
          'settings.personalOrchestration.effort.leveledHelper',
          'This model identifier already encodes the reasoning effort.'
        )
      : resolved.status === 'unsupported'
        ? t(
            'settings.personalOrchestration.effort.unsupportedHelper',
            'This model does not support adjusting reasoning effort.'
          )
        : null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Select
          value={selectValue}
          disabled={disabled || isDisabledState}
          onValueChange={(next) => onChange(next === DEFAULT_EFFORT_VALUE ? undefined : next)}
        >
          <SelectTrigger id={id} size="sm" className="min-w-0 flex-1">
            <SelectValue placeholder={followDefaultLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_EFFORT_VALUE} description={defaultDescription}>
              {followDefaultLabel}
            </SelectItem>
            {showPreservedOption && normalizedValue ? (
              <SelectItem value={normalizedValue} description={preservedDescription}>
                {formatSlotEffortLabel(normalizedValue, t)}
              </SelectItem>
            ) : null}
            {resolved.choices.map((choice) => (
              <SelectItem key={choice.value} value={choice.value} description={choice.description}>
                {formatSlotEffortLabel(choice.value, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isDisabledState && normalizedValue ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => onChange(undefined)}
          >
            {t('settings.personalOrchestration.effort.clearButton', 'Clear')}
          </Button>
        ) : null}
      </div>
      {helperText ? <p className="text-xs text-muted-foreground">{helperText}</p> : null}
    </div>
  )
}

function SlotEffortPickerStandalone(props: SlotEffortPickerProps): React.JSX.Element {
  const catalog = useHarnessModelCatalog(props.harness, props.model?.trim() || undefined)
  return <SlotEffortPickerBody {...props} catalog={catalog} />
}

export function SlotEffortPicker(props: SlotEffortPickerProps): React.JSX.Element {
  return props.catalog ? (
    <SlotEffortPickerBody {...props} catalog={props.catalog} />
  ) : (
    <SlotEffortPickerStandalone {...props} />
  )
}
