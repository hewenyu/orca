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
import { cn } from '@/lib/class-names'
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
  useHarnessModelCatalog,
  type HarnessCatalogModel,
  type UseHarnessModelCatalogResult
} from './use-harness-model-catalog'

const DEFAULT_MODEL_VALUE = '__default__'
const CUSTOM_MODEL_VALUE = '__custom__'

export function formatSlotModelLabel(
  slot: NormalizedAgentSlot,
  liveModels?: readonly Pick<AgentSessionModelOption, 'id' | 'label'>[]
): string {
  const model = slot.launchConfig?.model?.trim()
  if (!model) {
    return '跟随默认模型'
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

function formatModelDescription(model: HarnessCatalogModel): string | undefined {
  const parts = [
    model.isDefault ? '默认' : null,
    model.legacy ? '旧版' : null,
    model.description || (model.id !== model.label ? model.id : null)
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : undefined
}

function formatCatalogHelper(args: {
  harness: PersonalHarnessId
  loading: boolean
  refreshing: boolean
  unavailable: AgentSessionUnavailable | null
  origin: 'unknown' | 'live-session' | 'probe'
  modelCount: number
}): { text: string; tone: 'muted' | 'warning' } | null {
  const { displayName, cliCommand } = PERSONAL_HARNESS_CATALOG[args.harness]
  if (args.loading) {
    return { text: `正在获取 ${displayName} 可用模型列表…`, tone: 'muted' }
  }
  if (args.refreshing) {
    return { text: `正在刷新 ${displayName} 可用模型列表…`, tone: 'muted' }
  }
  if (args.unavailable) {
    const text =
      args.unavailable.reason === 'cliMissing'
        ? `未检测到 ${cliCommand} CLI，安装后点击刷新即可获取模型列表。`
        : args.unavailable.reason === 'notSignedIn'
          ? `尚未登录 ${displayName}，登录后点击刷新即可获取模型列表。`
          : `${cliCommand} 命令无法执行，请检查安装或命令配置后刷新重试。`
    return { text, tone: 'warning' }
  }
  if (args.modelCount === 0 && args.origin === 'unknown') {
    return {
      text: `暂未获取到 ${displayName} 可用模型，可点击刷新重试，或跟随默认 / 自定义模型。`,
      tone: 'muted'
    }
  }
  return null
}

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
  const helper = formatCatalogHelper({
    harness,
    loading,
    refreshing,
    unavailable,
    origin,
    modelCount: models.length
  })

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

  const preservedDescription = loading
    ? '正在加载可用模型列表…'
    : refreshing
      ? '正在刷新可用模型列表…'
      : '当前已保存（未在当前列表中）'

  const renderModelItem = (model: HarnessCatalogModel): React.JSX.Element => (
    <SelectItem key={model.id} value={model.id} description={formatModelDescription(model)}>
      {model.label}
    </SelectItem>
  )

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Select value={selectValue} disabled={disabled} onValueChange={handleSelectChange}>
          <SelectTrigger id={id} size="sm" className="min-w-0 flex-1">
            <SelectValue placeholder="跟随 Harness 默认模型" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              value={DEFAULT_MODEL_VALUE}
              description={
                defaultModel ? `当前默认：${defaultModel.label}` : '使用工具自身默认模型'
              }
            >
              跟随 Harness 默认模型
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
                  <SelectLabel>旧版模型</SelectLabel>
                  {legacyModels.map(renderModelItem)}
                </SelectGroup>
              </>
            ) : null}
            <SelectSeparator />
            <SelectItem value={CUSTOM_MODEL_VALUE} description="手动输入任意模型标识">
              自定义模型…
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
              aria-label="刷新模型列表"
              onClick={refresh}
            >
              <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {busy ? '正在刷新模型列表…' : '刷新模型列表'}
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
          placeholder="输入模型标识（留空恢复默认模型）"
          aria-label="自定义模型标识"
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
