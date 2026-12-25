import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'

export type DesktopRuntimePreferences = {
  desktopShell?: { path: string; args: string[] | null }
  desktopExperiments?: { agentHibernation?: boolean; idleMinutes?: number; sharedCodex?: boolean }
}
export function desktopRuntimePatch({
  desktopShell,
  desktopExperiments
}: DesktopRuntimePreferences): Partial<GlobalSettings> {
  return {
    ...(desktopShell
      ? {
          terminalDefaultShell: desktopShell.path,
          terminalDefaultShellArgs: desktopShell.path ? (desktopShell.args ?? undefined) : undefined
        }
      : {}),
    ...(desktopExperiments?.agentHibernation !== undefined
      ? { experimentalAgentHibernation: desktopExperiments.agentHibernation }
      : {}),
    ...(desktopExperiments?.idleMinutes !== undefined
      ? { agentHibernationIdleMs: desktopExperiments.idleMinutes * 60000 }
      : {}),
    ...(desktopExperiments?.sharedCodex !== undefined
      ? {
          experimentalSharedCodexServers: desktopExperiments.sharedCodex,
          experimentalSharedCodexServersUserSet: true as const
        }
      : {})
  }
}
