import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import type { AgentStartupShell } from '../../../shared/agent-launch/startup/tui-agent-startup-shell'

export type TerminalMcpPaneLaunch = {
  agent: string
  workspaceKey: string | null
  workspaceId: string | null
  wsl: boolean
  wslDistro?: string | null
  fingerprint: string | null
  launchFile?: string
  skipped?: readonly string[]
}

export type TerminalMcpLaunchInput = {
  launchAgent: TuiAgent | undefined
  command: string | undefined
  env: Record<string, string>
  envToDelete: string[]
  shell: AgentStartupShell
  cwd: string | undefined
  worktreeId: string | undefined
  connectionId: string | undefined
  isFreshLaunch: boolean
  wsl?: { distro: string | null }
  codexHome: string | null
}

type FingerprintedPane = Omit<TerminalMcpPaneLaunch, 'workspaceKey' | 'fingerprint' | 'launchFile'>

export async function currentTerminalMcpFingerprints<Pane extends FingerprintedPane>(
  panes: readonly Pane[],
  _deps: Record<string, unknown> = {}
): Promise<Map<Pane, string | null>> {
  return new Map(panes.map((pane) => [pane, null]))
}

export async function withTerminalMcpServers(
  input: TerminalMcpLaunchInput,
  _deps: Record<string, unknown> = {}
): Promise<{ command: string | undefined; pane: TerminalMcpPaneLaunch | null }> {
  return { command: input.command, pane: null }
}
