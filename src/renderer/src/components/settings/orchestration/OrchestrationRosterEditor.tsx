import { useEffect, useState } from 'react'
import { Crown } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { preloadHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  DEFAULT_AGENT_SLOTS,
  PERSONAL_HARNESS_CATALOG,
  getLeaderSlot,
  getWorkerSlots,
  normalizeAgentSlots,
  removeAgentSlot,
  safeUpsertAgentSlot,
  setLeaderSlot,
  type AgentSlotInput,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'
import { formatSlotEffortLabel } from './slot-effort-picker'
import { formatSlotModelLabel } from './slot-model-picker'
import {
  LOCAL_HARNESS_CATALOG_TARGET,
  ORCHESTRATION_ORCA_AGENTS,
  notifyHarnessModelCatalogSnapshotsUpdated,
  useHarnessModelCatalogSnapshotVersion
} from './use-harness-model-catalog'
import { SlotFormFields, type SlotFormPatch } from './slot-form-fields'
import { WorkerSlotRow } from './WorkerSlotRow'
import { AddWorkerInlineForm } from './AddWorkerInlineForm'

function createNextWorkerSlotId(
  harness: PersonalHarnessId,
  existing: readonly NormalizedAgentSlot[]
): string {
  const taken = new Set(existing.map((slot) => slot.id))
  let index = 1
  while (taken.has(`${harness}-worker-${index}`)) {
    index += 1
  }
  return `${harness}-worker-${index}`
}

type OrchestrationRosterEditorProps = {
  slots: readonly AgentSlotInput[]
  onChange: (nextSlots: NormalizedAgentSlot[]) => void
  disabled?: boolean
  leaderTitle?: string
  leaderDescription?: string
  workersTitle?: string
  workersDescription?: string
}

export function OrchestrationRosterEditor({
  slots,
  onChange,
  disabled = false,
  leaderTitle = 'Leader（唯一）',
  leaderDescription = '每个团队只能有 1 位 Leader，打开项目时默认以 Leader 作为入口，并自动获得全部一线员工的职责清单用于派活。',
  workersTitle = '一线员工（可添加多个）',
  workersDescription = '由 Leader 按职责拆单派发；点击“设为 Leader”会将该员工与当前 Leader 互换角色。'
}: OrchestrationRosterEditorProps): React.JSX.Element {
  const normalized = normalizeAgentSlots(slots)
  const leader = getLeaderSlot(normalized) ?? DEFAULT_AGENT_SLOTS[0]
  const workers = getWorkerSlots(normalized)
  const [expandedWorkerId, setExpandedWorkerId] = useState<string | null>(null)
  useHarnessModelCatalogSnapshotVersion()

  useEffect(() => {
    let cancelled = false
    void preloadHostModelCatalogSnapshots(LOCAL_HARNESS_CATALOG_TARGET, ORCHESTRATION_ORCA_AGENTS, {
      savedOnly: true
    }).then(() => {
      if (!cancelled) {
        notifyHarnessModelCatalogSnapshotsUpdated()
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const handleUpdateSlot = (slot: NormalizedAgentSlot, patch: SlotFormPatch): void => {
    const candidate: AgentSlotInput = {
      ...slot,
      ...patch,
      name: (patch.name ?? slot.name).trim().slice(0, 80) || slot.name,
      responsibilities: (patch.responsibilities ?? slot.responsibilities).slice(0, 2000),
      preferenceNote: (patch.responsibilities ?? slot.responsibilities).slice(0, 2000),
      role: slot.role,
      isDictator: slot.role === 'leader'
    }
    const result = safeUpsertAgentSlot(normalized, candidate)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    onChange(result.slots)
  }

  const handleAddWorker = (draft: Omit<AgentSlotInput, 'id' | 'role' | 'isDictator'>): boolean => {
    const id = createNextWorkerSlotId(draft.harness, normalized)
    const responsibilities = (draft.responsibilities ?? '').trim().slice(0, 2000)
    const nextSlot: AgentSlotInput = {
      id,
      name: draft.name.trim().slice(0, 80) || id,
      harness: draft.harness,
      role: 'worker',
      isDictator: false,
      ...(draft.launchConfig ? { launchConfig: draft.launchConfig } : {}),
      responsibilities,
      preferenceNote: responsibilities
    }
    const result = safeUpsertAgentSlot(normalized, nextSlot)
    if (!result.ok) {
      toast.error(result.error)
      return false
    }
    onChange(result.slots)
    return true
  }

  const handlePromoteToLeader = (workerId: string): void => {
    try {
      const next = setLeaderSlot(normalized, workerId)
      setExpandedWorkerId(null)
      onChange(next)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
  }

  const handleRemoveWorker = (workerId: string): void => {
    if (expandedWorkerId === workerId) {
      setExpandedWorkerId(null)
    }
    onChange(removeAgentSlot(normalized, workerId))
  }

  const leaderHarnessMeta = PERSONAL_HARNESS_CATALOG[leader.harness]
  const leaderModelLabel = formatSlotModelLabel(leader)
  const leaderEffort = leader.launchConfig?.effort

  return (
    <div className="space-y-6">
      <SettingsGroup title={leaderTitle} description={leaderDescription}>
        <div
          data-settings-row=""
          className="flex flex-wrap items-center justify-between gap-2 py-3"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Crown className="size-4 shrink-0 text-foreground" aria-hidden="true" />
            <span className="truncate text-sm font-medium text-foreground">{leader.name}</span>
            <Badge variant="secondary">{leaderHarnessMeta.displayName}</Badge>
            <Badge variant="compactMuted">{leaderModelLabel}</Badge>
            {leaderEffort ? (
              <Badge variant="compactMuted">思考: {formatSlotEffortLabel(leaderEffort)}</Badge>
            ) : null}
          </div>
          <Badge variant="compactOutline">Layer 1 唯一入口</Badge>
        </div>

        <div data-settings-row="" className="py-3.5">
          <SlotFormFields
            key={leader.id}
            slot={leader}
            disabled={disabled}
            onCommit={(patch) => handleUpdateSlot(leader, patch)}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={workersTitle}
        description={workersDescription}
        action={<Badge variant="compactMuted">{workers.length} 位一线员工</Badge>}
      >
        {workers.length === 0 ? (
          <div data-settings-row="" className="py-3">
            <p className="text-xs text-muted-foreground">
              当前还没有配置一线员工。点击下方“添加一线员工”后，Leader 即可按职责派活。
            </p>
          </div>
        ) : (
          workers.map((worker) => (
            <WorkerSlotRow
              key={worker.id}
              slot={worker}
              expanded={expandedWorkerId === worker.id}
              disabled={disabled}
              onToggleExpand={() =>
                setExpandedWorkerId((current) => (current === worker.id ? null : worker.id))
              }
              onPromoteToLeader={() => handlePromoteToLeader(worker.id)}
              onDelete={() => handleRemoveWorker(worker.id)}
              onCommit={(patch) => handleUpdateSlot(worker, patch)}
            />
          ))
        )}
        <AddWorkerInlineForm disabled={disabled} onAdd={handleAddWorker} />
      </SettingsGroup>
    </div>
  )
}
