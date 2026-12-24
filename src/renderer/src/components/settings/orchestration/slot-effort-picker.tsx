import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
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

const EFFORT_LABELS: Readonly<Record<string, string>> = {
  none: '无 (None)',
  off: '关闭 (Off)',
  minimal: '极低 (Minimal)',
  low: '低 (Low)',
  medium: '中 (Medium)',
  high: '高 (High)',
  xhigh: '超高 (Extra high)',
  max: '最大 (Max)',
  ultra: '极致 (Ultra)',
  persistent: '持久 (Persistent)'
}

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

export function formatSlotEffortLabel(effort: string | undefined): string {
  const normalized = normalizeEffortValue(effort)
  if (!normalized) {
    return '跟随默认强度'
  }
  return EFFORT_LABELS[normalized.toLowerCase()] ?? normalized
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
  if (staticModel) {
    const effortOption = findCatalogOption(staticModel, 'effort')
    if (!effortOption || effortOption.kind.type !== 'select') {
      return { status: 'unsupported', choices: [] }
    }
    const choices = orderEffortLevels(
      effortOption.kind.choices.filter((choice) => choice.value.toLowerCase() !== 'default')
    )
    return choices.length > 0
      ? {
          status: 'supported',
          choices,
          defaultEffort: normalizeEffortValue(effortOption.kind.defaultValue)
        }
      : { status: 'unsupported', choices: [] }
  }
  const unknownEffortOption = launchCatalog.unknownModelOptions?.find(
    (option) => option.id === 'effort'
  )
  if (!unknownEffortOption || unknownEffortOption.kind.type !== 'select') {
    return { status: 'unsupported', choices: [] }
  }
  const choices = orderEffortLevels(
    unknownEffortOption.kind.choices.filter((choice) => choice.value.toLowerCase() !== 'default')
  )
  return {
    status: 'supported',
    choices,
    defaultEffort: normalizeEffortValue(unknownEffortOption.kind.defaultValue)
  }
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
    return effort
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
  const normalizedValue = normalizeEffortValue(value)
  const resolved = resolveSlotEffortState({
    harness,
    model,
    liveModels: catalog.models
  })
  const isDisabledState = resolved.status === 'leveled' || resolved.status === 'unsupported'
  const showPreservedOption =
    Boolean(normalizedValue) && !resolved.choices.some((choice) => choice.value === normalizedValue)
  const selectValue = normalizedValue ?? DEFAULT_EFFORT_VALUE
  const defaultDescription = resolved.defaultEffort
    ? `当前默认：${formatSlotEffortLabel(resolved.defaultEffort)}`
    : '使用模型默认思考强度'
  const preservedDescription = catalog.loading
    ? '正在加载可用思考强度…'
    : catalog.refreshing
      ? '正在刷新可用思考强度…'
      : '当前已保存（未在当前列表中）'
  const helperText =
    resolved.status === 'leveled'
      ? '该模型标识已包含思考强度'
      : resolved.status === 'unsupported'
        ? '该模型不支持调整思考强度'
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
            <SelectValue placeholder="跟随默认强度" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_EFFORT_VALUE} description={defaultDescription}>
              跟随默认强度
            </SelectItem>
            {showPreservedOption && normalizedValue ? (
              <SelectItem value={normalizedValue} description={preservedDescription}>
                {formatSlotEffortLabel(normalizedValue)}
              </SelectItem>
            ) : null}
            {resolved.choices.map((choice) => (
              <SelectItem key={choice.value} value={choice.value} description={choice.description}>
                {formatSlotEffortLabel(choice.value)}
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
            清除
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
