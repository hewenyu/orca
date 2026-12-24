import { useId, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
  type AgentSlotInput,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'
import { SlotModelPicker } from './slot-model-picker'
import { parseSlotExtraArgs } from './slot-form-fields'

type AddWorkerInlineFormProps = {
  disabled?: boolean
  onAdd: (draft: Omit<AgentSlotInput, 'id' | 'role' | 'isDictator'>) => boolean
}

export function AddWorkerInlineForm({
  disabled = false,
  onAdd
}: AddWorkerInlineFormProps): React.JSX.Element {
  const baseId = useId()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [harness, setHarness] = useState<PersonalHarnessId>('claude')
  const [model, setModel] = useState<string | undefined>(undefined)
  const [modelLabel, setModelLabel] = useState<string | undefined>(undefined)
  const [extraArgsRaw, setExtraArgsRaw] = useState('')
  const [responsibilities, setResponsibilities] = useState('')

  const resetForm = (): void => {
    setName('')
    setHarness('claude')
    setModel(undefined)
    setModelLabel(undefined)
    setExtraArgsRaw('')
    setResponsibilities('')
  }

  const handleHarnessChange = (nextHarness: PersonalHarnessId): void => {
    if (nextHarness === harness) {
      return
    }
    setModel(undefined)
    setModelLabel(undefined)
    setHarness(nextHarness)
  }

  const handleSubmit = (): void => {
    const extraArgs = parseSlotExtraArgs(extraArgsRaw)
    const created = onAdd({
      name: name.trim() || `${PERSONAL_HARNESS_CATALOG[harness].displayName} 一线员工`,
      harness,
      launchConfig: {
        ...(model ? { model } : {}),
        ...(model && modelLabel ? { modelLabel } : {}),
        ...(extraArgs.length > 0 ? { extraArgs } : {})
      },
      responsibilities: responsibilities.trim().slice(0, 2000)
    })
    if (created) {
      resetForm()
      setOpen(false)
    }
  }

  if (!open) {
    return (
      <div
        data-settings-row=""
        className="flex flex-wrap items-center justify-between gap-3 py-2.5"
      >
        <p className="text-xs text-muted-foreground">
          可按需新增多位一线员工，由 Leader 按工作职责派发任务。
        </p>
        <Button
          type="button"
          variant="outline"
          size="toolbar"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <Plus className="size-3.5" />
          添加一线员工
        </Button>
      </div>
    )
  }

  return (
    <div data-settings-row="" className="space-y-3 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">新增一线员工</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${baseId}-name`} className="text-xs font-medium text-foreground">
            角色名称
          </Label>
          <Input
            id={`${baseId}-name`}
            density="compact"
            disabled={disabled}
            maxLength={80}
            value={name}
            placeholder="例如 前端实现员工 / 代码审计员工"
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${baseId}-harness`} className="text-xs font-medium text-foreground">
            所属工具 (Harness)
          </Label>
          <Select
            value={harness}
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
          <Label htmlFor={`${baseId}-model`} className="text-xs font-medium text-foreground">
            模型（可选）
          </Label>
          <SlotModelPicker
            id={`${baseId}-model`}
            harness={harness}
            value={model}
            savedModelLabel={modelLabel}
            disabled={disabled}
            onChange={(nextModel, nextModelLabel) => {
              setModel(nextModel)
              setModelLabel(nextModel ? nextModelLabel : undefined)
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${baseId}-args`} className="text-xs font-medium text-foreground">
            附加启动参数（可选）
          </Label>
          <Input
            id={`${baseId}-args`}
            density="compact"
            variant="code"
            disabled={disabled}
            value={extraArgsRaw}
            placeholder="空格分隔，例如 --verbose"
            onChange={(event) => setExtraArgsRaw(event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor={`${baseId}-responsibilities`}
          className="text-xs font-medium text-foreground"
        >
          工作职责与功能
        </Label>
        <Textarea
          id={`${baseId}-responsibilities`}
          rows={2}
          maxLength={2000}
          disabled={disabled}
          className="min-h-14 text-xs md:text-xs"
          value={responsibilities}
          placeholder="说明该一线员工擅长负责的功能域或交付职责…"
          onChange={(event) => setResponsibilities(event.target.value)}
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="toolbar"
          onClick={() => {
            resetForm()
            setOpen(false)
          }}
        >
          取消
        </Button>
        <Button type="button" size="toolbar" disabled={disabled} onClick={handleSubmit}>
          <Plus className="size-3.5" />
          确认添加
        </Button>
      </div>
    </div>
  )
}
