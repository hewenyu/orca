import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { PersonalHarnessId } from '../../../../../shared/personal/agent-slots'
import {
  formatCatalogHelper,
  formatModelDescription,
  formatSlotModelLabel
} from './slot-model-picker-copy'
import {
  useHarnessModelCatalog,
  type HarnessCatalogModel,
  type UseHarnessModelCatalogResult
} from './use-harness-model-catalog'

export { formatSlotModelLabel }

const DEFAULT_MODEL_VALUE = '__default__'
const CUSTOM_MODEL_VALUE = '__custom__'

type SlotModelPickerProps = {
  id?: string
  harness: PersonalHarnessId
  value: string | undefined
  savedModelLabel?: string
  disabled?: boolean
  catalog?: UseHarnessModelCatalogResult
  onChange: (nextModel: string | undefined, nextModelLabel?: string | undefined) => void
}

function SlotModelPickerBody({
  id,
  harness,
  value,
  savedModelLabel,
  disabled = false,
  catalog,
  onChange
}: Omit<SlotModelPickerProps, 'catalog'> & {
  catalog: UseHarnessModelCatalogResult
}): React.JSX.Element {
  const t = useTranslate()
  const trimmedValue = value?.trim() ?? ''
  const trimmedSavedLabel = savedModelLabel?.trim() || undefined
  const { models, loading, refreshing, unavailable, origin, refresh } = catalog
  const [prevHarness, setPrevHarness] = useState(harness)
  const [explicitCustom, setExplicitCustom] = useState(false)
  const [customDraft, setCustomDraft] = useState<string | null>(null)
  if (prevHarness !== harness) {
    setPrevHarness(harness)
    setExplicitCustom(false)
    setCustomDraft(null)
  }
  const matchedLiveModel =
    trimmedValue.length > 0 ? models.find((entry) => entry.id === trimmedValue) : undefined
  const showPreservedOption = trimmedValue.length > 0 && !matchedLiveModel
  const defaultModel = models.find((entry) => entry.isDefault)
  const primaryModels = models.filter((entry) => !entry.legacy)
  const legacyModels = models.filter((entry) => entry.legacy)
  const busy = loading || refreshing
  const selectValue = explicitCustom
    ? CUSTOM_MODEL_VALUE
    : trimmedValue.length === 0
      ? DEFAULT_MODEL_VALUE
      : trimmedValue
  const helper = formatCatalogHelper(
    {
      harness,
      loading,
      refreshing,
      unavailable,
      origin,
      modelCount: models.length
    },
    t
  )

  const commitCustomDraft = (raw: string): void => {
    const next = raw.trim().slice(0, 120)
    setCustomDraft(null)
    if (!next) {
      setExplicitCustom(false)
      if (trimmedValue.length > 0) {
        onChange(undefined, undefined)
      }
      return
    }
    const liveMatch = models.find((entry) => entry.id === next)
    if (liveMatch) {
      setExplicitCustom(false)
    }
    if (next !== trimmedValue || (liveMatch && liveMatch.label !== trimmedSavedLabel)) {
      onChange(next, liveMatch?.label)
    }
  }

  const handleSelectChange = (next: string): void => {
    setCustomDraft(null)
    if (next === DEFAULT_MODEL_VALUE) {
      setExplicitCustom(false)
      onChange(undefined, undefined)
      return
    }
    if (next === CUSTOM_MODEL_VALUE) {
      setExplicitCustom(true)
      return
    }
    setExplicitCustom(false)
    const picked = models.find((entry) => entry.id === next)
    onChange(next, picked?.label ?? (next === trimmedValue ? trimmedSavedLabel : undefined))
  }

  const followHarnessDefaultLabel = t(
    'settings.personalOrchestration.model.followHarnessDefault',
    'Follow harness default model'
  )
  const preservedDescription = loading
    ? t('settings.personalOrchestration.model.loadingPreserved', 'Loading available models…')
    : refreshing
      ? t(
          'settings.personalOrchestration.model.refreshingPreserved',
          'Refreshing available models…'
        )
      : t(
          'settings.personalOrchestration.model.savedNotInList',
          'Currently saved (not in current list)'
        )

  const renderModelItem = (model: HarnessCatalogModel): React.JSX.Element => (
    <SelectItem key={model.id} value={model.id} description={formatModelDescription(model, t)}>
      {model.label}
    </SelectItem>
  )

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Select value={selectValue} disabled={disabled} onValueChange={handleSelectChange}>
          <SelectTrigger id={id} size="sm" className="min-w-0 flex-1">
            <SelectValue placeholder={followHarnessDefaultLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              value={DEFAULT_MODEL_VALUE}
              description={
                defaultModel
                  ? t(
                      'settings.personalOrchestration.model.currentDefault',
                      'Current default: {{model}}',
                      { model: defaultModel.label }
                    )
                  : t(
                      'settings.personalOrchestration.model.useHarnessDefaultDesc',
                      'Use the harness’s default model'
                    )
              }
            >
              {followHarnessDefaultLabel}
            </SelectItem>
            {showPreservedOption ? (
              <SelectItem value={trimmedValue} description={preservedDescription}>
                {trimmedSavedLabel || trimmedValue}
              </SelectItem>
            ) : null}
            {primaryModels.map(renderModelItem)}
            {legacyModels.length > 0 ? (
              <>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel>
                    {t('settings.personalOrchestration.model.legacyGroupLabel', 'Legacy models')}
                  </SelectLabel>
                  {legacyModels.map(renderModelItem)}
                </SelectGroup>
              </>
            ) : null}
            <SelectSeparator />
            <SelectItem
              value={CUSTOM_MODEL_VALUE}
              description={t(
                'settings.personalOrchestration.model.customModelDesc',
                'Enter any model identifier manually'
              )}
            >
              {t('settings.personalOrchestration.model.customModelLabel', 'Custom model…')}
            </SelectItem>
          </SelectContent>
        </Select>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={disabled || busy}
              aria-label={t(
                'settings.personalOrchestration.model.refreshTooltip',
                'Refresh model list'
              )}
              onClick={refresh}
            >
              <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {busy
              ? t(
                  'settings.personalOrchestration.model.refreshingTooltip',
                  'Refreshing model list…'
                )
              : t('settings.personalOrchestration.model.refreshTooltip', 'Refresh model list')}
          </TooltipContent>
        </Tooltip>
      </div>
      {explicitCustom ? (
        <Input
          density="compact"
          variant="code"
          disabled={disabled}
          maxLength={120}
          value={customDraft ?? trimmedValue}
          placeholder={t(
            'settings.personalOrchestration.model.customInputPlaceholder',
            'Enter model ID (leave blank for default)'
          )}
          aria-label={t(
            'settings.personalOrchestration.model.customInputAriaLabel',
            'Custom model identifier'
          )}
          onChange={(event) => setCustomDraft(event.target.value)}
          onBlur={(event) => commitCustomDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur()
            }
          }}
        />
      ) : null}
      {helper ? (
        <p
          className={cn(
            'text-xs',
            helper.tone === 'warning' ? 'text-status-warning-foreground' : 'text-muted-foreground'
          )}
        >
          {helper.text}
        </p>
      ) : null}
    </div>
  )
}

function SlotModelPickerStandalone(props: SlotModelPickerProps): React.JSX.Element {
  const catalog = useHarnessModelCatalog(props.harness, props.value?.trim() || undefined)
  return <SlotModelPickerBody {...props} catalog={catalog} />
}

export function SlotModelPicker(props: SlotModelPickerProps): React.JSX.Element {
  return props.catalog ? (
    <SlotModelPickerBody {...props} catalog={props.catalog} />
  ) : (
    <SlotModelPickerStandalone {...props} />
  )
}
