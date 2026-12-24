import { ChevronDown, ChevronUp, Crown, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  PERSONAL_HARNESS_CATALOG,
  type NormalizedAgentSlot
} from '../../../../../shared/personal/agent-slots'
import { formatSlotEffortLabel } from './slot-effort-picker'
import { formatSlotModelLabel } from './slot-model-picker'
import { useHarnessModelCatalogSnapshotVersion } from './use-harness-model-catalog'
import { SlotFormFields, type SlotFormPatch } from './slot-form-fields'

type WorkerSlotRowProps = {
  slot: NormalizedAgentSlot
  expanded: boolean
  disabled?: boolean
  onToggleExpand: () => void
  onPromoteToLeader: () => void
  onDelete: () => void
  onCommit: (patch: SlotFormPatch) => void
}

export function WorkerSlotRow({
  slot,
  expanded,
  disabled = false,
  onToggleExpand,
  onPromoteToLeader,
  onDelete,
  onCommit
}: WorkerSlotRowProps): React.JSX.Element {
  useHarnessModelCatalogSnapshotVersion()
  const harnessMeta = PERSONAL_HARNESS_CATALOG[slot.harness]
  const modelLabel = formatSlotModelLabel(slot)
  const effort = slot.launchConfig?.effort

  return (
    <div data-settings-row="" className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{slot.name}</span>
            <Badge variant="secondary">{harnessMeta.displayName}</Badge>
            <Badge variant="compactMuted">{modelLabel}</Badge>
            {effort ? (
              <Badge variant="compactMuted">思考: {formatSlotEffortLabel(effort)}</Badge>
            ) : null}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {slot.responsibilities || '未填写工作职责，建议补充以便 Leader 精准派活'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="toolbar"
            disabled={disabled}
            onClick={onPromoteToLeader}
          >
            <Crown className="size-3.5" />
            设为 Leader
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="toolbar"
            aria-expanded={expanded}
            onClick={onToggleExpand}
          >
            {expanded ? (
              <>
                收起
                <ChevronUp className="size-3.5" />
              </>
            ) : (
              <>
                编辑
                <ChevronDown className="size-3.5" />
              </>
            )}
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted-destructive"
                size="icon-toolbar"
                disabled={disabled}
                aria-label={`删除一线员工 ${slot.name}`}
                onClick={onDelete}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              删除一线员工
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {expanded ? (
        <div className="mt-3 border-t border-border/60 pt-3">
          <SlotFormFields key={slot.id} slot={slot} disabled={disabled} onCommit={onCommit} />
        </div>
      ) : null}
    </div>
  )
}
