import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  PERSONAL_FIRST_BATCH_HARNESSES,
  PERSONAL_HARNESS_CATALOG,
  type AgentSlotLaunchConfig,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'
import { SlotEffortPicker, reconcileSlotEffortForModel } from './slot-effort-picker'
import { SlotModelPicker } from './slot-model-picker'
import { useHarnessModelCatalog } from './use-harness-model-catalog'

export function parseSlotExtraArgs(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .slice(0, 32)
    .map((token) => token.slice(0, 240))
}

export type SlotFormPatch = {
  name?: string
  harness?: PersonalHarnessId
  launchConfig?: AgentSlotLaunchConfig
  responsibilities?: string
}

type SlotFormFieldsProps = {
  slot: NormalizedAgentSlot
  disabled?: boolean
  onCommit: (patch: SlotFormPatch) => void
}

export function SlotFormFields({
  slot,
  disabled = false,
  onCommit
}: SlotFormFieldsProps): React.JSX.Element {
  const baseId = useId()
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [extraArgsDraft, setExtraArgsDraft] = useState<string | null>(null)
  const [responsibilitiesDraft, setResponsibilitiesDraft] = useState<string | null>(null)
  const catalog = useHarnessModelCatalog(
    slot.harness,
    slot.launchConfig?.model?.trim() || undefined
  )

  const displayedName = nameDraft ?? slot.name
  const storedExtraArgs = slot.launchConfig?.extraArgs?.join(' ') ?? ''
  const displayedExtraArgs = extraArgsDraft ?? storedExtraArgs
  const displayedResponsibilities = responsibilitiesDraft ?? slot.responsibilities

  const commitName = (raw: string): void => {
    const trimmed = raw.trim().slice(0, 80)
    setNameDraft(null)
    const fallback = trimmed || slot.name
    if (fallback !== slot.name) {
      onCommit({ name: fallback })
    }
  }

  const commitExtraArgs = (raw: string): void => {
    setExtraArgsDraft(null)
    const parsed = parseSlotExtraArgs(raw)
    const nextJoined = parsed.join(' ')
    if (nextJoined !== storedExtraArgs) {
      onCommit({
        launchConfig: {
          ...slot.launchConfig,
          extraArgs: parsed.length > 0 ? parsed : undefined
        }
      })
    }
  }

  const commitResponsibilities = (raw: string): void => {
    const trimmed = raw.trim().slice(0, 2000)
    setResponsibilitiesDraft(null)
    if (trimmed !== slot.responsibilities) {
      onCommit({ responsibilities: trimmed })
    }
  }

  const handleHarnessChange = (nextHarness: PersonalHarnessId): void => {
    if (nextHarness === slot.harness) {
      return
    }
    onCommit({
      harness: nextHarness,
      launchConfig: {
        ...slot.launchConfig,
        model: undefined,
        modelLabel: undefined,
        effort: undefined
      }
    })
  }

  const responsibilitiesPlaceholder =
    slot.role === 'leader'
      ? '说明 Leader 的需求沟通、任务拆解、向一线员工派活与验收交付职责…'
      : '说明该一线员工负责的专项领域与交付范围（如前端实现、只读代码审计）…'

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-name`}>
            角色名称
          </Label>
          <Input
            id={`${baseId}-name`}
            density="compact"
            disabled={disabled}
            maxLength={80}
            value={displayedName}
            placeholder={slot.role === 'leader' ? '例如 项目 Leader' : '例如 全栈开发员工'}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={(event) => commitName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur()
              }
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-harness`}>
            所属工具 (Harness)
          </Label>
          <Select
            value={slot.harness}
            disabled={disabled}
            onValueChange={(value) => handleHarnessChange(value as PersonalHarnessId)}
          >
            <SelectTrigger id={`${baseId}-harness`} size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERSONAL_FIRST_BATCH_HARNESSES.map((harnessId) => (
                <SelectItem key={harnessId} value={harnessId}>
                  {PERSONAL_HARNESS_CATALOG[harnessId].displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-model`}>
            模型（可选）
          </Label>
          <SlotModelPicker
            id={`${baseId}-model`}
            harness={slot.harness}
            value={slot.launchConfig?.model}
            savedModelLabel={slot.launchConfig?.modelLabel}
            disabled={disabled}
            catalog={catalog}
            onChange={(nextModel, nextModelLabel) =>
              onCommit({
                launchConfig: {
                  ...slot.launchConfig,
                  model: nextModel,
                  modelLabel: nextModel ? nextModelLabel : undefined,
                  effort: reconcileSlotEffortForModel({
                    harness: slot.harness,
                    nextModel,
                    currentEffort: slot.launchConfig?.effort,
                    liveModels: catalog.models
                  })
                }
              })
            }
          />
        </div>

        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-effort`}>
            思考强度（可选）
          </Label>
          <SlotEffortPicker
            id={`${baseId}-effort`}
            harness={slot.harness}
            model={slot.launchConfig?.model}
            value={slot.launchConfig?.effort}
            disabled={disabled}
            catalog={catalog}
            onChange={(nextEffort) =>
              onCommit({
                launchConfig: {
                  ...slot.launchConfig,
                  effort: nextEffort
                }
              })
            }
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label variant="settings" htmlFor={`${baseId}-args`}>
          附加启动参数（可选）
        </Label>
        <Input
          id={`${baseId}-args`}
          density="compact"
          variant="code"
          disabled={disabled}
          value={displayedExtraArgs}
          placeholder="空格分隔，例如 --verbose"
          onChange={(event) => setExtraArgsDraft(event.target.value)}
          onBlur={(event) => commitExtraArgs(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur()
            }
          }}
        />
      </div>

      <div className="space-y-1.5">
        <Label variant="settings" htmlFor={`${baseId}-responsibilities`}>
          工作职责与功能
        </Label>
        <Textarea
          id={`${baseId}-responsibilities`}
          rows={2}
          maxLength={2000}
          disabled={disabled}
          className="min-h-14"
          value={displayedResponsibilities}
          placeholder={responsibilitiesPlaceholder}
          onChange={(event) => setResponsibilitiesDraft(event.target.value)}
          onBlur={(event) => commitResponsibilities(event.target.value)}
        />
      </div>
    </div>
  )
}
