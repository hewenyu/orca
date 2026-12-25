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
import type { PersonalHarnessId } from '../../../../../shared/personal/harness-catalog'
import {
  normalizeEffortValue,
  resolveSlotEffortState
} from '../../../../../shared/personal/slot-effort'
import {
  useHarnessModelCatalog,
  type UseHarnessModelCatalogResult
} from './use-harness-model-catalog'

const DEFAULT_EFFORT_VALUE = '__default__'

export { reconcileSlotEffortForModel } from '../../../../../shared/personal/slot-effort'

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
