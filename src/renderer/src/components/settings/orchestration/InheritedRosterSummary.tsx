import { useEffect } from 'react'
import { Crown, SlidersHorizontal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { preloadHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { PERSONAL_HARNESS_CATALOG } from '../../../../../shared/personal/agent-slots'
import type { EffectiveOrchestrationRoster } from '../../../../../shared/personal/repo-orchestration-config'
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

  return (
    <SettingsGroup
      title="当前生效团队（继承全局默认）"
      description="此项目尚未创建独立的 .orca/orchestration.json，当前直接沿用全局默认团队。"
      action={
        <Button type="button" size="toolbar" disabled={busy} onClick={onCustomize}>
          <SlidersHorizontal className="size-3.5" />
          为此项目自定义团队
        </Button>
      }
    >
      <div data-settings-row="" className="space-y-1 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Crown className="size-3.5 shrink-0 text-foreground" aria-hidden="true" />
          <span className="text-sm font-medium text-foreground">{leader.name}</span>
          <Badge variant="compactOutline">Leader</Badge>
          <Badge variant="secondary">{leaderHarness.displayName}</Badge>
          <Badge variant="compactMuted">{formatSlotModelLabel(leader)}</Badge>
          {leader.launchConfig?.effort ? (
            <Badge variant="compactMuted">
              思考: {formatSlotEffortLabel(leader.launchConfig.effort)}
            </Badge>
          ) : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {leader.responsibilities || '未填写工作职责'}
        </p>
      </div>

      {workers.length === 0 ? (
        <div data-settings-row="" className="py-3">
          <p className="text-xs text-muted-foreground">
            全局默认团队暂未配置一线员工，可在全局设置或为此项目自定义团队后添加。
          </p>
        </div>
      ) : (
        workers.map((worker) => (
          <div key={worker.id} data-settings-row="" className="space-y-1 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium text-foreground">{worker.name}</span>
              <Badge variant="compactSubtle">一线员工</Badge>
              <Badge variant="secondary">
                {PERSONAL_HARNESS_CATALOG[worker.harness].displayName}
              </Badge>
              <Badge variant="compactMuted">{formatSlotModelLabel(worker)}</Badge>
              {worker.launchConfig?.effort ? (
                <Badge variant="compactMuted">
                  思考: {formatSlotEffortLabel(worker.launchConfig.effort)}
                </Badge>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {worker.responsibilities || '未填写工作职责'}
            </p>
          </div>
        ))
      )}
    </SettingsGroup>
  )
}
