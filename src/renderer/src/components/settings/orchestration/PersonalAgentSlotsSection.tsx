import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  DEFAULT_AGENT_SLOTS,
  normalizeAgentSlots
} from '../../../../../shared/personal/agent-slots'
import { OrchestrationRosterEditor } from './OrchestrationRosterEditor'

type PersonalAgentSlotsSectionProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

export function PersonalAgentSlotsSection({
  settings,
  updateSettings
}: PersonalAgentSlotsSectionProps): React.JSX.Element {
  const slots = normalizeAgentSlots(settings.personalAgentSlots ?? DEFAULT_AGENT_SLOTS)

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">
          全局默认团队（Leader 与一线员工）
        </h2>
        <p className="text-xs text-muted-foreground">
          任何未单独配置 <code>.orca/orchestration.json</code>{' '}
          的项目都会自动继承这里的全局默认团队。打开项目时默认以 Leader
          作为入口，并自动向其注入一线员工职责清单。
        </p>
      </div>

      <OrchestrationRosterEditor
        slots={slots}
        onChange={(nextSlots) => {
          void updateSettings({ personalAgentSlots: nextSlots })
        }}
      />
    </div>
  )
}
