import { useEffect, useState } from 'react'
import { Crown } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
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
import { localizeSlotName } from './slot-display-i18n'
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
  leaderTitle,
  leaderDescription,
  workersTitle,
  workersDescription
}: OrchestrationRosterEditorProps): React.JSX.Element {
  const t = useTranslate()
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

  const resolvedLeaderTitle =
    leaderTitle ?? t('settings.personalOrchestration.roster.leaderTitle', 'Leader (Single)')
  const resolvedLeaderDescription =
    leaderDescription ??
    t(
      'settings.personalOrchestration.roster.leaderDescription',
      'Each team has exactly one Leader. Opening a project defaults to the Leader as the entry point and automatically provides the full roster of frontline worker responsibilities for dispatching.'
    )
  const resolvedWorkersTitle =
    workersTitle ??
    t('settings.personalOrchestration.roster.workersTitle', 'Frontline Workers (Multiple Allowed)')
  const resolvedWorkersDescription =
    workersDescription ??
    t(
      'settings.personalOrchestration.roster.workersDescription',
      'Dispatched by the Leader based on responsibilities. Clicking "Set as Leader" swaps this worker with the current Leader.'
    )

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
  const leaderModelLabel = formatSlotModelLabel(leader, undefined, t)
  const leaderEffort = leader.launchConfig?.effort

  return (
    <div className="space-y-6">
      <SettingsGroup title={resolvedLeaderTitle} description={resolvedLeaderDescription}>
        <div
          data-settings-row=""
          className="flex flex-wrap items-center justify-between gap-2 py-3"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Crown className="size-4 shrink-0 text-foreground" aria-hidden="true" />
            <span className="truncate text-sm font-medium text-foreground">
              {localizeSlotName(leader.name, t)}
            </span>
            <Badge variant="secondary">{leaderHarnessMeta.displayName}</Badge>
            <Badge variant="compactMuted">{leaderModelLabel}</Badge>
            {leaderEffort ? (
              <Badge variant="compactMuted">
                {t('settings.personalOrchestration.badges.effort', 'Effort: {{effort}}', {
                  effort: formatSlotEffortLabel(leaderEffort, t)
                })}
              </Badge>
            ) : null}
          </div>
          <Badge variant="compactOutline">
            {t('settings.personalOrchestration.roster.layer1EntryBadge', 'Layer 1 Entry')}
          </Badge>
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
        title={resolvedWorkersTitle}
        description={resolvedWorkersDescription}
        action={
          <Badge variant="compactMuted">
            {t('settings.personalOrchestration.roster.workerCount', '{{count}} frontline workers', {
              count: workers.length,
              defaultValue_one: '{{count}} frontline worker'
            })}
          </Badge>
        }
      >
        {workers.length === 0 ? (
          <div data-settings-row="" className="py-3">
            <p className="text-xs text-muted-foreground">
              {t(
                'settings.personalOrchestration.roster.emptyWorkers',
                'No frontline workers configured yet. Click "Add Frontline Worker" below so the Leader can dispatch tasks by responsibility.'
              )}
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
