import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { AgentModelCatalogStore } from './agent-model-catalog-store'

// The settings that pick the binary and environment an agent's probe and chats launch with.
type AgentLaunchSettings = Partial<
  Pick<
    GlobalSettings,
    | 'agentCmdOverrides'
    | 'agentDefaultEnv'
    | 'agentDefaultArgs'
    | 'nativeChatInheritShellEnvironment'
    | 'nativeChatShellEnvironmentVariables'
    | 'terminalWindowsShell'
    | 'terminalWindowsPowerShellImplementation'
    | 'httpProxyUrl'
    | 'httpProxyBypassRules'
  >
>

function launchKeys(settings: AgentLaunchSettings): Map<string, string> {
  const commands = new Map<string, string | undefined>(
    Object.entries(settings.agentCmdOverrides ?? {})
  )
  const envs = new Map<string, Record<string, string> | undefined>(
    Object.entries(settings.agentDefaultEnv ?? {})
  )
  const keys = new Map<string, string>()
  for (const agent of new Set([
    ...commands.keys(),
    ...envs.keys(),
    ...Object.keys(settings.agentDefaultArgs ?? {})
  ])) {
    const env = Object.entries(envs.get(agent) ?? {}).sort(([a], [b]) => a.localeCompare(b, 'en'))
    keys.set(
      agent,
      JSON.stringify([commands.get(agent) ?? null, env, settings.agentDefaultArgs?.[agent]])
    )
  }
  return keys
}

export function agentsWithChangedLaunchSettings(
  previous: AgentLaunchSettings,
  next: AgentLaunchSettings
): string[] {
  const before = launchKeys(previous)
  const after = launchKeys(next)
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    (agent) => before.get(agent) !== after.get(agent)
  )
}

export function createAgentModelCatalogSettingsExpiry(
  store: Pick<AgentModelCatalogStore, 'expireAgent' | 'expireLaunchScopes'>,
  initial: AgentLaunchSettings
): (settings: AgentLaunchSettings) => void {
  let launch = initial
  return (settings) => {
    const environment = (value: AgentLaunchSettings): string =>
      JSON.stringify([
        value.nativeChatInheritShellEnvironment,
        value.nativeChatShellEnvironmentVariables,
        value.terminalWindowsShell,
        value.terminalWindowsPowerShellImplementation,
        value.httpProxyUrl,
        value.httpProxyBypassRules
      ])
    if (environment(launch) !== environment(settings)) {
      store.expireLaunchScopes()
    }
    const next = settings
    for (const agent of agentsWithChangedLaunchSettings(launch, next)) {
      store.expireAgent(agent)
    }
    launch = next
  }
}
