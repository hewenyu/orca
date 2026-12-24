import { useEffect } from 'react'
import { Crown, SlidersHorizontal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { preloadHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { PERSONAL_HARNESS_CATALOG } from '../../../../../shared/personal/agent-slots'
import type { EffectiveOrchestrationRoster } from '../../../../../shared/personal/repo-orchestration-config'
import { localizeSlotName, localizeSlotResponsibilities } from './slot-display-i18n'
import { formatSlotEffortLabel } from './slot-effort-picker'
import { formatSlotModelLabel } from './slot-model-picker'
import {
  LOCAL_HARNESS_CATALOG_TARGET,
  ORCHESTRATION_ORCA_AGENTS,
  notifyHarnessModelCatalogSnapshotsUpdated,
  useHarnessModelCatalogSnapshotVersion
} from './use-harness-model-catalog'

type InheritedRosterSummaryProps = {
  roster: EffectiveOrchestrationRoster
  busy?: boolean
  onCustomize: () => void
}

export function InheritedRosterSummary({
  roster,
  busy = false,
  onCustomize
}: InheritedRosterSummaryProps): React.JSX.Element {
  const t = useTranslate()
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
  const { leader, workers } = roster
  const leaderHarness = PERSONAL_HARNESS_CATALOG[leader.harness]
  const leaderResponsibilities = localizeSlotResponsibilities(leader.responsibilities, t)

  return (
    <SettingsGroup
      title={t(
        'settings.personalOrchestration.inherited.title',
        'Active Team (Inheriting Global Default)'
      )}
      description={t(
        'settings.personalOrchestration.inherited.description',
        'This project does not have its own .orca/orchestration.json yet and currently inherits the global default team.'
      )}
      action={
        <Button type="button" size="toolbar" disabled={busy} onClick={onCustomize}>
          <SlidersHorizontal className="size-3.5" />
          {t(
            'settings.personalOrchestration.inherited.customizeButton',
            'Customize Team for Project'
          )}
        </Button>
      }
    >
      <div data-settings-row="" className="space-y-1 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Crown className="size-3.5 shrink-0 text-foreground" aria-hidden="true" />
          <span className="text-sm font-medium text-foreground">
            {localizeSlotName(leader.name, t)}
          </span>
          <Badge variant="compactOutline">
            {t('settings.personalOrchestration.badges.leader', 'Leader')}
          </Badge>
          <Badge variant="secondary">{leaderHarness.displayName}</Badge>
          <Badge variant="compactMuted">{formatSlotModelLabel(leader, undefined, t)}</Badge>
          {leader.launchConfig?.effort ? (
            <Badge variant="compactMuted">
              {t('settings.personalOrchestration.badges.effort', 'Effort: {{effort}}', {
                effort: formatSlotEffortLabel(leader.launchConfig.effort, t)
              })}
            </Badge>
          ) : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {leaderResponsibilities ||
            t(
              'settings.personalOrchestration.inherited.noResponsibilities',
              'No responsibilities specified'
            )}
        </p>
      </div>

      {workers.length === 0 ? (
        <div data-settings-row="" className="py-3">
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.personalOrchestration.inherited.emptyWorkers',
              'No frontline workers are configured in the global default team yet. Add them in global settings or customize the team for this project.'
            )}
          </p>
        </div>
      ) : (
        workers.map((worker) => {
          const workerResponsibilities = localizeSlotResponsibilities(worker.responsibilities, t)
          return (
            <div key={worker.id} data-settings-row="" className="space-y-1 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-medium text-foreground">
                  {localizeSlotName(worker.name, t)}
                </span>
                <Badge variant="compactSubtle">
                  {t('settings.personalOrchestration.badges.frontlineWorker', 'Frontline Worker')}
                </Badge>
                <Badge variant="secondary">
                  {PERSONAL_HARNESS_CATALOG[worker.harness].displayName}
                </Badge>
                <Badge variant="compactMuted">{formatSlotModelLabel(worker, undefined, t)}</Badge>
                {worker.launchConfig?.effort ? (
                  <Badge variant="compactMuted">
                    {t('settings.personalOrchestration.badges.effort', 'Effort: {{effort}}', {
                      effort: formatSlotEffortLabel(worker.launchConfig.effort, t)
                    })}
                  </Badge>
                ) : null}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {workerResponsibilities ||
                  t(
                    'settings.personalOrchestration.inherited.noResponsibilities',
                    'No responsibilities specified'
                  )}
              </p>
            </div>
          )
        })
      )}
    </SettingsGroup>
  )
}
