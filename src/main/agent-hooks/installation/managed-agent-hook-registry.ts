import { errorStatus } from './managed-agent-hook-status-report'
import type {
  AgentHookInstallStatus,
  AgentHookTarget
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import type { HookInstallAgent } from '../../../shared/telemetry/schemas/telemetry-daemon-event-schemas'
import type { AgentLaunchProfileSettings } from '../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import { antigravityHookService } from '../../antigravity/hook-service'
import { claudeHookService } from '../../claude/hook-service'
import { codexHookService } from '../../codex/hooks/installation/hook-service'

export type ManagedAgentHookInstallOptions = {
  userInitiated?: boolean
  cliVersion?: string
  /** Re-checked by installers that await before writing, so a mid-install disable wins. */
  shouldContinue?: () => boolean
  /** The agents' launch settings, for an agent whose Arguments pick where it runs. */
  launchSettings?: AgentLaunchProfileSettings
}
export type ManagedAgentHookInstaller = readonly [
  HookInstallAgent,
  (
    options?: ManagedAgentHookInstallOptions
  ) => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]
export type ManagedAgentHookScriptRefreshOptions = {
  /** Whether to resolve the relocated Windows daemon host path when refreshing scripts; defaults to true. */
  resolveWindowsRuntimePath?: boolean
}
export type ManagedAgentHookScriptRefresher = readonly [
  HookInstallAgent,
  (options?: ManagedAgentHookScriptRefreshOptions) => Promise<void>
]
export type ManagedAgentHookRemover = readonly [
  HookInstallAgent,
  (
    options?: Pick<ManagedAgentHookInstallOptions, 'launchSettings'>
  ) => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]
export type ManagedAgentHookAsyncRemover = readonly [
  HookInstallAgent,
  () => Promise<AgentHookInstallStatus>
]
export type ManagedAgentHookStatusReader = readonly [
  HookInstallAgent,
  () => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]

export const MANAGED_AGENT_HOOK_INSTALLERS: readonly ManagedAgentHookInstaller[] = [
  ['claude', (options) => claudeHookService.install({ claudeVersion: options?.cliVersion })],
  ['codex', () => codexHookService.reconcileHooks()],
  ['antigravity', (options) => antigravityHookService.install(options)]
]

export const MANAGED_AGENT_HOOK_SCRIPT_REFRESHERS: readonly ManagedAgentHookScriptRefresher[] = [
  ['claude', () => claudeHookService.refreshManagedScripts()],
  ['codex', () => codexHookService.refreshManagedScripts()],
  ['antigravity', (options) => antigravityHookService.refreshManagedScripts(options)]
]

export const MANAGED_AGENT_HOOK_REMOVERS: readonly ManagedAgentHookRemover[] = [
  ['claude', () => claudeHookService.remove()],
  ['codex', () => codexHookService.remove()],
  ['antigravity', () => antigravityHookService.remove()]
]

export const MANAGED_AGENT_HOOK_ASYNC_REMOVERS: readonly ManagedAgentHookAsyncRemover[] = []

export const MANAGED_AGENT_HOOK_STATUS_READERS: readonly ManagedAgentHookStatusReader[] = [
  ['claude', () => claudeHookService.getStatus()],
  ['codex', () => codexHookService.getStatus()],
  ['antigravity', () => antigravityHookService.getStatus()]
]

export function selectedInstallers(options: {
  agents?: readonly AgentHookTarget[]
}): readonly ManagedAgentHookInstaller[] {
  if (!options.agents) {
    return MANAGED_AGENT_HOOK_INSTALLERS
  }
  const allowed = new Set(options.agents)
  return MANAGED_AGENT_HOOK_INSTALLERS.filter(([agent]) => allowed.has(agent))
}

export async function runInstaller(
  entry: ManagedAgentHookInstaller,
  onInstallError: ((agent: AgentHookTarget, error: unknown) => void) | undefined,
  options: ManagedAgentHookInstallOptions
): Promise<AgentHookInstallStatus> {
  const [agent, install] = entry
  try {
    return await install(options)
  } catch (error) {
    console.error(`[agent-hooks] Failed to install ${agent} managed hooks:`, error)
    try {
      onInstallError?.(agent, error)
    } catch (telemetryError) {
      console.error('[agent-hooks] Failed to record install-failure telemetry:', telemetryError)
    }
    return errorStatus(agent, error)
  }
}
