import { useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  getSuggestedModelsForHarness,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'

const DEFAULT_MODEL_VALUE = '__default__'
const CUSTOM_MODEL_VALUE = '__custom__'

export function formatSlotModelLabel(slot: NormalizedAgentSlot): string {
  const model = slot.launchConfig?.model?.trim()
  if (!model) {
    return '默认模型'
  }
  const suggested = getSuggestedModelsForHarness(slot.harness)
  const matched = suggested.find((entry) => entry.id === model)
  return matched ? matched.label : model
}

type SlotModelPickerProps = {
  id?: string
  harness: PersonalHarnessId
  value: string | undefined
  disabled?: boolean
  onChange: (nextModel: string | undefined) => void
}

export function SlotModelPicker({
  id,
  harness,
  value,
  disabled = false,
  onChange
}: SlotModelPickerProps): React.JSX.Element {
  const suggested = getSuggestedModelsForHarness(harness)
  const trimmedValue = value?.trim() ?? ''
  const isSuggested =
    trimmedValue.length > 0 && suggested.some((entry) => entry.id === trimmedValue)
  const [explicitCustom, setExplicitCustom] = useState(false)
  const [customDraft, setCustomDraft] = useState<string | null>(null)

  const isCustomMode = explicitCustom || (trimmedValue.length > 0 && !isSuggested)
  const selectValue =
    trimmedValue.length === 0
      ? explicitCustom
        ? CUSTOM_MODEL_VALUE
        : DEFAULT_MODEL_VALUE
      : isSuggested
        ? trimmedValue
        : CUSTOM_MODEL_VALUE

  const displayedCustomValue = customDraft ?? (isSuggested ? '' : trimmedValue)

  const commitCustomDraft = (raw: string): void => {
    const next = raw.trim().slice(0, 120)
    setCustomDraft(null)
    if (!next) {
      setExplicitCustom(false)
      if (trimmedValue.length > 0) {
        onChange(undefined)
      }
      return
    }
    if (next !== trimmedValue) {
      onChange(next)
    }
  }

  return (
    <div className="space-y-1.5">
      <Select
        value={selectValue}
        disabled={disabled}
        onValueChange={(next) => {
          setCustomDraft(null)
          if (next === DEFAULT_MODEL_VALUE) {
            setExplicitCustom(false)
            onChange(undefined)
            return
          }
          if (next === CUSTOM_MODEL_VALUE) {
            setExplicitCustom(true)
            return
          }
          setExplicitCustom(false)
          onChange(next)
        }}
      >
        <SelectTrigger id={id} size="sm" className="w-full">
          <SelectValue placeholder="使用默认模型" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT_MODEL_VALUE} description="由工具默认配置决定">
            使用默认模型
          </SelectItem>
          {suggested.map((model) => (
            <SelectItem key={model.id} value={model.id} description={model.description}>
              {model.label}
            </SelectItem>
          ))}
          <SelectItem value={CUSTOM_MODEL_VALUE} description="手动输入任意模型标识">
            自定义模型…
          </SelectItem>
        </SelectContent>
      </Select>
      {isCustomMode ? (
        <Input
          density="compact"
          variant="code"
          disabled={disabled}
          maxLength={120}
          value={displayedCustomValue}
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
    </div>
  )
}
