import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

export type RuntimeDesktopSettings = Partial<
  Pick<
    GlobalSettings,
    | 'personalAgentSlots'
    | 'openInApplications'
    | 'keybindings'
    | 'tabSwitchKeybindingSeed'
    | 'searchKeybindingSeed'
    | 'nonMacSearchKeybindingSeed'
    | 'workspaceBoardAvailable'
    | 'experimentalAgentDashboardPopout'
    | 'floatingWorkspaceInSettings'
    | 'floatingTerminalEnabled'
    | 'floatingTerminalCwd'
    | 'floatingTerminalTrustedCwds'
    | 'floatingTerminalNewTabMenuLayout'
  >
>
