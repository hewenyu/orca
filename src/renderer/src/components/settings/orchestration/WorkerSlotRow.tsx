import { ChevronDown, ChevronUp, Crown, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  PERSONAL_HARNESS_CATALOG,
  type NormalizedAgentSlot
} from '../../../../../shared/personal/agent-slots'
import { localizeSlotName, localizeSlotResponsibilities } from './slot-display-i18n'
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
  const t = useTranslate()
  useHarnessModelCatalogSnapshotVersion()
  const harnessMeta = PERSONAL_HARNESS_CATALOG[slot.harness]
  const displayName = localizeSlotName(slot.name, t)
  const displayResponsibilities = localizeSlotResponsibilities(slot.responsibilities, t)
  const modelLabel = formatSlotModelLabel(slot, undefined, t)
  const effort = slot.launchConfig?.effort

  return (
    <div data-settings-row="" className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{displayName}</span>
            <Badge variant="secondary">{harnessMeta.displayName}</Badge>
            <Badge variant="compactMuted">{modelLabel}</Badge>
            {effort ? (
              <Badge variant="compactMuted">
                {t('settings.personalOrchestration.badges.effort', 'Effort: {{effort}}', {
                  effort: formatSlotEffortLabel(effort, t)
                })}
              </Badge>
            ) : null}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {displayResponsibilities ||
              t(
                'settings.personalOrchestration.workerRow.noResponsibilities',
                'No responsibilities set. Add details so the Leader can dispatch work accurately.'
              )}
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
            {t('settings.personalOrchestration.workerRow.setAsLeader', 'Set as Leader')}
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
                {t('settings.personalOrchestration.workerRow.collapse', 'Collapse')}
                <ChevronUp className="size-3.5" />
              </>
            ) : (
              <>
                {t('settings.personalOrchestration.workerRow.edit', 'Edit')}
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
                aria-label={t(
                  'settings.personalOrchestration.workerRow.deleteAriaLabel',
                  'Remove frontline worker {{name}}',
                  { name: displayName }
                )}
                onClick={onDelete}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {t(
                'settings.personalOrchestration.workerRow.deleteTooltip',
                'Remove frontline worker'
              )}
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
