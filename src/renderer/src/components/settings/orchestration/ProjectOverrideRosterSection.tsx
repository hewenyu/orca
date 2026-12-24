import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import type { PersonalRepoOrchestrationSnapshot } from '../../../../../preload/api/personal/personal-orchestration-bridge'
import type { NormalizedAgentSlot } from '../../../../../shared/personal/agent-slots'
import { OrchestrationRosterEditor } from './OrchestrationRosterEditor'

type ProjectOverrideRosterSectionProps = {
  snapshot: PersonalRepoOrchestrationSnapshot
  busy: boolean
  onSaveSlots: (nextSlots: NormalizedAgentSlot[]) => void
  onResetToGlobal: () => void
}

export function ProjectOverrideRosterSection({
  snapshot,
  busy,
  onSaveSlots,
  onResetToGlobal
}: ProjectOverrideRosterSectionProps): React.JSX.Element {
  const rawConfigJson = snapshot.config ? JSON.stringify(snapshot.config, null, 2) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-settings-heading font-semibold text-foreground">
            项目自定义团队
            {snapshot.config ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                rev {snapshot.config.revision}
              </span>
            ) : null}
          </h3>
          <p className="text-xs text-muted-foreground">
            保存至 <code>{snapshot.configPath}</code>，仅覆盖当前项目，不影响全局默认团队。
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="toolbar"
          disabled={busy}
          onClick={onResetToGlobal}
        >
          <RotateCcw className="size-3.5" />
          恢复全局默认
        </Button>
      </div>

      <OrchestrationRosterEditor
        slots={snapshot.effectiveRoster.slots}
        disabled={busy}
        onChange={onSaveSlots}
      />

      {rawConfigJson ? (
        <SettingsGroup>
          <SettingsGroupDisclosure
            label="查看 .orca/orchestration.json"
            description="只读配置文件预览"
            flush
          >
            <pre className="scrollbar-sleek mb-3 max-h-64 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs text-foreground">
              {rawConfigJson}
            </pre>
          </SettingsGroupDisclosure>
        </SettingsGroup>
      ) : null}
    </div>
  )
}
