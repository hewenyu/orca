import { useState } from 'react'
import { Crown, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  DEFAULT_AGENT_SLOTS,
  PERSONAL_FIRST_BATCH_HARNESSES,
  PERSONAL_HARNESS_CATALOG,
  normalizeAgentSlots,
  removeAgentSlot,
  safeUpsertAgentSlot,
  setDictatorSlot,
  type AgentSlot,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'

type PersonalAgentSlotsSectionProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

function createNextSlotId(harness: PersonalHarnessId, existing: readonly AgentSlot[]): string {
  const taken = new Set(existing.map((slot) => slot.id))
  let index = 1
  while (taken.has(`${harness}-slot-${index}`)) {
    index += 1
  }
  return `${harness}-slot-${index}`
}

export function PersonalAgentSlotsSection({
  settings,
  updateSettings
}: PersonalAgentSlotsSectionProps): React.JSX.Element {
  const slots = normalizeAgentSlots(settings.personalAgentSlots ?? DEFAULT_AGENT_SLOTS)
  const [draftHarness, setDraftHarness] = useState<PersonalHarnessId>('claude')
  const [draftName, setDraftName] = useState('')
  const [draftModelLabel, setDraftModelLabel] = useState('')
  const [draftExtraArgs, setDraftExtraArgs] = useState('')
  const [draftNote, setDraftNote] = useState('')
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({})
  const [extraArgsDrafts, setExtraArgsDrafts] = useState<Record<string, string>>({})

  const parseExtraArgs = (raw: string): string[] =>
    raw
      .trim()
      .split(/\s+/)
      .filter((token) => token.length > 0)
      .slice(0, 32)
      .map((token) => token.slice(0, 240))

  const saveSlots = (next: AgentSlot[]): void => {
    void updateSettings({ personalAgentSlots: next })
  }

  const handleAddSlot = (): void => {
    const id = createNextSlotId(draftHarness, slots)
    const trimmedName =
      draftName.trim() || `${PERSONAL_HARNESS_CATALOG[draftHarness].displayName} (${id})`
    const extraArgs = parseExtraArgs(draftExtraArgs)
    const nextSlot: AgentSlot = {
      id,
      name: trimmedName.slice(0, 80),
      harness: draftHarness,
      launchConfig: {
        ...(draftModelLabel.trim() ? { modelLabel: draftModelLabel.trim().slice(0, 120) } : {}),
        ...(extraArgs.length > 0 ? { extraArgs: extraArgs.slice(0, 32) } : {})
      },
      preferenceNote: draftNote.trim().slice(0, 2000),
      isDictator: slots.length === 0
    }
    const result = safeUpsertAgentSlot(slots, nextSlot)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    saveSlots(result.slots)
    setDraftName('')
    setDraftModelLabel('')
    setDraftExtraArgs('')
    setDraftNote('')
  }

  const handleUpdateSlot = (slot: AgentSlot, patch: Partial<AgentSlot>): void => {
    const candidate: AgentSlot = { ...slot, ...patch }
    if (!candidate.name.trim()) {
      candidate.name = slot.id
    }
    if (candidate.name.length > 80) {
      candidate.name = candidate.name.slice(0, 80)
    }
    if (candidate.preferenceNote.length > 2000) {
      candidate.preferenceNote = candidate.preferenceNote.slice(0, 2000)
    }
    if (candidate.launchConfig?.modelLabel && candidate.launchConfig.modelLabel.length > 120) {
      candidate.launchConfig = {
        ...candidate.launchConfig,
        modelLabel: candidate.launchConfig.modelLabel.slice(0, 120)
      }
    }
    const result = safeUpsertAgentSlot(slots, candidate)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    saveSlots(result.slots)
  }

  return (
    <div className="space-y-4 py-4">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-foreground">
            Agent 槽位与独裁者配置（严格两层拓扑）
          </h3>
          <Badge variant="outline">Layer 1 唯一独裁者 → Layer 2 一线节点</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          角色与底层 Harness/模型完全解耦：支持同 Harness 多实例独立派发（例如独裁者 AGY
          派发独立审美审查 AGY），并可用自然语言填写偏好备注。严格两层仅禁止 Orca 层派生 Layer 3
          嵌套与 L2↔L2 互聊，各 Harness 内部原生子代理在 Layer 2 任务内保持自由可用；模型与鉴权由各
          Harness 后台自行维护。
        </p>
      </div>

      <div className="space-y-3">
        {slots.map((slot) => {
          const harnessMeta = PERSONAL_HARNESS_CATALOG[slot.harness]
          return (
            <div
              key={slot.id}
              className="rounded-lg border border-border bg-card/50 p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{slot.name}</span>
                  <Badge variant="secondary">{harnessMeta.displayName}</Badge>
                  <code className="text-xs text-muted-foreground">{slot.id}</code>
                  {slot.isDictator ? (
                    <Badge variant="default">
                      <Crown className="size-3" />
                      Layer 1 唯一独裁者
                    </Badge>
                  ) : (
                    <Badge variant="outline">Layer 2 一线节点</Badge>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {!slot.isDictator ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => saveSlots(setDictatorSlot(slots, slot.id))}
                    >
                      <Crown className="mr-1 size-3.5" />
                      设为独裁者
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={slots.length <= 1}
                    aria-label={`Remove slot ${slot.name}`}
                    onClick={() => saveSlots(removeAgentSlot(slots, slot.id))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                  value={nameDrafts[slot.id] ?? slot.name}
                  maxLength={80}
                  placeholder="槽位名称"
                  onChange={(e) => {
                    const nextValue = e.target.value
                    setNameDrafts((prev) => ({ ...prev, [slot.id]: nextValue }))
                    if (nextValue.trim().length > 0) {
                      handleUpdateSlot(slot, { name: nextValue })
                    }
                  }}
                  onBlur={(e) => {
                    const trimmed = e.target.value.trim()
                    setNameDrafts((prev) => {
                      const next = { ...prev }
                      delete next[slot.id]
                      return next
                    })
                    const fallback = trimmed || slot.id
                    if (fallback !== slot.name) {
                      handleUpdateSlot(slot, { name: fallback })
                    }
                  }}
                />
                <Select
                  value={slot.harness}
                  onValueChange={(value) =>
                    handleUpdateSlot(slot, { harness: value as PersonalHarnessId })
                  }
                >
                  <SelectTrigger>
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
                <Input
                  value={slot.launchConfig?.modelLabel ?? ''}
                  maxLength={120}
                  placeholder="模型/用途标识（仅供备注）"
                  onChange={(e) =>
                    handleUpdateSlot(slot, {
                      launchConfig: {
                        ...slot.launchConfig,
                        modelLabel: e.target.value || undefined
                      }
                    })
                  }
                />
                <Input
                  value={extraArgsDrafts[slot.id] ?? slot.launchConfig?.extraArgs?.join(' ') ?? ''}
                  placeholder="附加启动参数（空格分隔，可选）"
                  onChange={(e) => {
                    const raw = e.target.value
                    setExtraArgsDrafts((prev) => ({ ...prev, [slot.id]: raw }))
                    const extraArgs = parseExtraArgs(raw)
                    handleUpdateSlot(slot, {
                      launchConfig: {
                        ...slot.launchConfig,
                        extraArgs: extraArgs.length > 0 ? extraArgs : undefined
                      }
                    })
                  }}
                  onBlur={() => {
                    setExtraArgsDrafts((prev) => {
                      const next = { ...prev }
                      delete next[slot.id]
                      return next
                    })
                  }}
                />
              </div>

              <Textarea
                rows={2}
                maxLength={2000}
                value={slot.preferenceNote}
                placeholder="用户偏好备注：写清你习惯让这个槽位做什么（如“专门做核心实现”“专门做只读对抗审计”“作为独裁者陪我发散沟通并统筹拆单”）"
                onChange={(e) => handleUpdateSlot(slot, { preferenceNote: e.target.value })}
              />
            </div>
          )
        })}
      </div>

      <div className="rounded-lg border border-dashed border-border p-3.5 space-y-2.5">
        <div className="text-xs font-medium text-foreground">新增 Agent 槽位</div>
        <div className="grid gap-2 sm:grid-cols-4">
          <Select
            value={draftHarness}
            onValueChange={(value) => setDraftHarness(value as PersonalHarnessId)}
          >
            <SelectTrigger>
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
          <Input
            value={draftName}
            maxLength={80}
            placeholder="槽位名称（如 Claude 前端执行）"
            onChange={(e) => setDraftName(e.target.value)}
          />
          <Input
            value={draftModelLabel}
            maxLength={120}
            placeholder="后台模型/配置标识（可选）"
            onChange={(e) => setDraftModelLabel(e.target.value)}
          />
          <Input
            value={draftExtraArgs}
            placeholder="附加启动参数（可选）"
            onChange={(e) => setDraftExtraArgs(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <Input
            value={draftNote}
            maxLength={2000}
            placeholder="自然语言偏好备注（例：专门负责写单测与修复边界 bug）"
            onChange={(e) => setDraftNote(e.target.value)}
          />
          <Button type="button" size="sm" onClick={handleAddSlot}>
            <Plus className="mr-1 size-4" />
            添加槽位
          </Button>
        </div>
      </div>
    </div>
  )
}
