export const PHASE1_STRIPPED_SURFACE_CODE = 'phase1_surface_disabled'

export const PERSONAL_SUPPORTED_TUI_AGENTS = ['antigravity', 'claude', 'codex'] as const
export type PersonalSupportedTuiAgent = (typeof PERSONAL_SUPPORTED_TUI_AGENTS)[number]
export const PERSONAL_SUPPORTED_TUI_AGENT_SET: ReadonlySet<string> = new Set(
  PERSONAL_SUPPORTED_TUI_AGENTS
)

export function isSupportedPersonalTuiAgent(agent: unknown): agent is PersonalSupportedTuiAgent {
  return typeof agent === 'string' && PERSONAL_SUPPORTED_TUI_AGENT_SET.has(agent)
}

export function unsupportedPersonalAgentMessage(agent?: string | null): string {
  const label = agent?.trim() ? ` "${agent.trim()}"` : ''
  return `Unsupported agent${label}. Sunshine supports only: antigravity (agy), claude (Claude Code), and codex (Codex).`
}

export const PERSONAL_PHASE1_SURFACES = {
  mobileRemoteControl: true,
  mobileEmulator: false,
  remotePairingAndDispatch: false,
  workerToWorkerChat: false,
  nestedLayer3Orchestration: false,
  embeddedBrowser: false,
  aiProviderAccounts: false,
  mcpManagement: false,
  orcaCloudAccount: false,
  osKeychainIntegration: false,
  computerUse: false,
  automations: false,
  bots: false,
  claudeAgentTeams: false,
  externalTaskIntegrations: false,
  plugins: false,
  voiceDictation: false,
  statsPage: false,
  telemetryAndCloudDiagnostics: false
} as const

export const STRIPPED_SETTINGS_SECTION_IDS: ReadonlySet<string> = new Set([
  'servers',
  'ssh',
  'mobile-emulator',
  'browser',
  'computer-use',
  'automations',
  'bots',
  'accounts',
  'mcp-servers',
  'orca-account',
  'artifacts',
  'shared-links',
  'share-skills',
  'integrations',
  'integrations-jira',
  'integrations-linear',
  'jira',
  'tasks',
  'linear',
  'plugins',
  'voice',
  'stats',
  'privacy'
])

export function isSettingsSectionStrippedInPhase1(sectionId: string): boolean {
  if (!PERSONAL_PHASE1_SURFACES.bots && sectionId.startsWith('bot:')) {
    return true
  }
  return STRIPPED_SETTINGS_SECTION_IDS.has(sectionId)
}

export function remoteDispatchDisabledMessage(server?: string | null): string {
  const suffix = server?.trim() ? ` (--on ${server.trim()})` : ''
  return `Cross-machine remote pairing and remote dispatch${suffix} are disabled in Sunshine Phase 1. Run orchestration locally.`
}

export function embeddedBrowserDisabledMessage(): string {
  return 'Embedded Browser is disabled in Sunshine Phase 1.'
}

export function mobileEmulatorDisabledMessage(): string {
  return 'Mobile Emulator is disabled in Sunshine.'
}

export function remotePairingDisabledMessage(): string {
  return 'Cross-machine remote pairing is disabled in Sunshine Phase 1.'
}

export function aiProviderAccountsDisabledMessage(): string {
  return 'AI Provider Account Management is disabled in Sunshine. Manage credentials directly in agy, Claude Code, and Codex.'
}

export function mcpManagementDisabledMessage(): string {
  return 'MCP server management is disabled in Sunshine. Configure MCP servers directly in each agent harness.'
}

export function orcaCloudAccountDisabledMessage(): string {
  return 'Orca Cloud sign-in and cloud sharing are disabled in Sunshine. All workspace and orchestration data stays local.'
}

export function computerUseDisabledMessage(): string {
  return 'Computer Use is disabled in Sunshine.'
}

export function automationsDisabledMessage(): string {
  return 'Automations are disabled in Sunshine.'
}

export function botsDisabledMessage(): string {
  return 'Bots, Bot Group Rooms, and external Bot connectors are disabled in Sunshine.'
}

export function claudeAgentTeamsDisabledMessage(): string {
  return 'Claude Agent Teams tmux spawning is disabled in Sunshine to preserve strict two-layer orchestration.'
}

export function externalTaskIntegrationsDisabledMessage(): string {
  return 'External task integrations (Tasks, Linear, and Jira) are disabled in Sunshine.'
}

export function pluginsDisabledMessage(): string {
  return 'The plugin system is disabled in Sunshine.'
}

export function voiceDictationDisabledMessage(): string {
  return 'Built-in voice dictation is disabled in Sunshine.'
}

export function statsPageDisabledMessage(): string {
  return 'The Stats usage page is disabled in Sunshine.'
}

export function telemetryAndCloudDiagnosticsDisabledMessage(): string {
  return 'Cloud telemetry and support diagnostic uploads are disabled in Sunshine.'
}
