import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

export type RuntimeDesktopSettings = Partial<
  Pick<
    GlobalSettings,
    | 'experimentalAgentHibernation'
    | 'agentHibernationIdleMs'
    | 'personalAgentSlots'
    | 'openInApplications'
    | 'terminalDefaultShellArgs'
    | 'keybindings'
    | 'tabSwitchKeybindingSeed'
    | 'searchKeybindingSeed'
    | 'nonMacSearchKeybindingSeed'
    | 'workspaceBoardAvailable'
    | 'experimentalAgentDashboardPopout'
    | 'floatingWorkspaceInSettings'
    | 'autoRenameBranchFromWork'
    | 'floatingTerminalEnabled'
    | 'floatingTerminalCwd'
    | 'floatingTerminalTrustedCwds'
    | 'floatingTerminalNewTabMenuLayout'
  >
>
