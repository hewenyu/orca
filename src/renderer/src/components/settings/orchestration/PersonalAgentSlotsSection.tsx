import { useTranslate } from '@/i18n/use-translate'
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
  const t = useTranslate()
  const slots = normalizeAgentSlots(settings.personalAgentSlots ?? DEFAULT_AGENT_SLOTS)

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">
          {t(
            'settings.personalOrchestration.globalTeam.title',
            'Global Default Team (Leader & Frontline Workers)'
          )}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            'settings.personalOrchestration.globalTeam.description',
            'Any project without its own .orca/orchestration.json automatically inherits this global default team. Opening a project starts with the Leader as the entry point and injects the frontline worker responsibilities automatically.'
          )}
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
