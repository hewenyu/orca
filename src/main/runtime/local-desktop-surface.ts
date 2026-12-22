const omittedFamilies = new Set([
  'accounts',
  'artifacts',
  'bots',
  'botShare',
  'sharedBots',
  'connector',
  'connectors',
  'orcaAccount',
  'agentCliUpdate',
  'updater',
  'usage',
  'google',
  'bitbucket',
  'linear',
  'jira',
  'composio',
  'slack',
  'lark',
  'webhooks',
  'mcpServers',
  'agentTeams',
  'browser',
  'desktopBrowserBridge',
  'managedServer',
  'mobileRelay',
  'mobileWeb',
  'orcad',
  'orchestration',
  'pairedServerAsks',
  'pairing',
  'ssh'
])

const omittedMethods = new Set([
  'github.listBindableAccounts',
  'github.validateAccountBinding',
  'agent.send',
  'worktree.releaseBotHome',
  'agentSession.accountUsage',
  'agentSession.signInEnv',
  'agentSession.cancelUsageLimitContinue',
  'agentSession.resumeUsageLimitContinue',
  'desktop.openMobilePairing',
  'host.peerDesktops',
  'host.declareClient',
  'host.declareAccount',
  'layout.getRemoteSnapshots',
  'network.browserTunnel',
  'network.portForward',
  'preflight.detectRemoteAgents',
  'preflight.detectRemoteWindowsTerminalCapabilities',
  'repo.addRemote',
  'runtimeEnvironment.wakeRecipeVm',
  'sidebarInputs.pairedServerRows'
])

const localSkills = new Set([
  'skills.discover',
  'skills.previewDelete',
  'skills.delete',
  'skills.planBundledOrca',
  'skills.executeBundledOrca',
  'skills.autoUpdateBundledOrca'
])

export function localDesktopMethodAvailable(name: string): boolean {
  return (
    !omittedFamilies.has(name.split('.', 1)[0]) &&
    !omittedMethods.has(name) &&
    !name.startsWith('agentSession.mcp') &&
    (!name.startsWith('skills.') || localSkills.has(name))
  )
}

// Some capabilities are versioned method names. Others historically use a distinct wire name.
const omittedCapabilityPrefixes = [
  'mcp-servers',
  'agent-session.mcp',
  'agent-session.account-',
  'agent-session.usage-limit-',
  'agent-session.send-usage-limit-',
  'agent-session.omp-resume-',
  'agent-session.structured.pi-',
  'agent.launch.pi-',
  'agent.launch.dsh-',
  'remote-runtime',
  'remote-server',
  'orca-account.',
  'agent-cli-',
  'session.tabs.qoderOwnedCreate',
  'github.account-expectation',
  'usage.',
  'bots.share-paired',
  'bots.group-',
  'bots.tools-',
  'bots.remote-offer',
  'agent.send',
  'network.browserTunnel',
  'terminal.paired',
  'desktop-browser-bridge',
  'updater.remote-control',
  'notifications.remote-push',
  'layout.remoteClient'
]

export function localDesktopCapability(name: string): boolean {
  return (
    localDesktopMethodAvailable(name) &&
    !/^agent-session\.(?:structured\.)?(?:copilot|kimi|cursor|opencode2|muse|dsh|kiro|hermes|qoder(?:-cn)?|qwen-code|codebuddy|zcode|gemini)-resume\./.test(
      name
    ) &&
    !/(?:^|\.)(?:mobile|phone)(?:[.-]|$)/.test(name) &&
    !omittedCapabilityPrefixes.some((prefix) => name.startsWith(prefix))
  )
}
