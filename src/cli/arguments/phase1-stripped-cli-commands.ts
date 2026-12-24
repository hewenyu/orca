import { RuntimeClientError } from '../runtime/connection/types'
import {
  aiProviderAccountsDisabledMessage,
  automationsDisabledMessage,
  botsDisabledMessage,
  claudeAgentTeamsDisabledMessage,
  computerUseDisabledMessage,
  embeddedBrowserDisabledMessage,
  externalTaskIntegrationsDisabledMessage,
  mcpManagementDisabledMessage,
  mobileEmulatorDisabledMessage,
  orcaCloudAccountDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  pluginsDisabledMessage,
  remotePairingDisabledMessage,
  statsPageDisabledMessage,
  voiceDictationDisabledMessage
} from '../../shared/personal/phase1-surface-policy'

const BOT_CLI_ROOT_COMMANDS: ReadonlySet<string> = new Set([
  'bot',
  'bots',
  'chat',
  'slack',
  'lark',
  'google',
  'gmail',
  'calendar',
  'contacts',
  'drive',
  'docs',
  'sheets',
  'webhooks'
])

const REMOTE_CLI_ROOT_COMMANDS: ReadonlySet<string> = new Set([
  'serve',
  'environment',
  'host',
  'ssh',
  'relay',
  'vm'
])

const REMOTE_PROJECT_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'setup-create',
  'setup-update',
  'setup-delete'
])

const BROWSER_CLI_ROOT_COMMANDS: ReadonlySet<string> = new Set([
  'browser',
  'open-url',
  'snapshot',
  'screenshot',
  'click',
  'fill',
  'type',
  'select',
  'scroll',
  'goto',
  'back',
  'reload',
  'eval',
  'wait',
  'check',
  'uncheck',
  'focus',
  'clear',
  'select-all',
  'keypress',
  'pdf',
  'full-screenshot',
  'hover',
  'drag',
  'upload',
  'exec',
  'extension',
  'cookie',
  'viewport',
  'geolocation',
  'intercept',
  'capture',
  'console',
  'network',
  'dblclick',
  'forward',
  'scrollintoview',
  'get',
  'is',
  'inserttext',
  'find',
  'set',
  'clipboard',
  'dialog',
  'storage',
  'download',
  'highlight',
  'mouse'
])

export function refuseStrippedCliCommand(commandPath: readonly string[]): void {
  const root = commandPath[0]
  if (!root) {
    return
  }
  if (!PERSONAL_PHASE1_SURFACES.computerUse && root === 'computer') {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, computerUseDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.automations && (root === 'automations' || root === 'automation')) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, automationsDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.bots && BOT_CLI_ROOT_COMMANDS.has(root)) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, botsDisabledMessage())
  }
  if (
    !PERSONAL_PHASE1_SURFACES.claudeAgentTeams &&
    (root === 'claude-teams' || root === 'agent-teams-tmux' || root === 'team' || root === 'teams')
  ) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, claudeAgentTeamsDisabledMessage())
  }
  if (
    !PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch &&
    (REMOTE_CLI_ROOT_COMMANDS.has(root) ||
      (root === 'project' &&
        typeof commandPath[1] === 'string' &&
        REMOTE_PROJECT_SUBCOMMANDS.has(commandPath[1])))
  ) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, remotePairingDisabledMessage())
  }
  if (
    root === 'pair' &&
    !PERSONAL_PHASE1_SURFACES.mobileRemoteControl &&
    !PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
  ) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, remotePairingDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.mobileEmulator && root === 'emulator') {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, mobileEmulatorDisabledMessage())
  }
  if (
    !PERSONAL_PHASE1_SURFACES.embeddedBrowser &&
    (BROWSER_CLI_ROOT_COMMANDS.has(root) ||
      (root === 'tab' && commandPath.length > 1 && commandPath[1] !== 'move'))
  ) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, embeddedBrowserDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts && (root === 'account' || root === 'accounts')) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, aiProviderAccountsDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.mcpManagement && root === 'mcp') {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, mcpManagementDisabledMessage())
  }
  if (
    !PERSONAL_PHASE1_SURFACES.orcaCloudAccount &&
    (root === 'auth' ||
      root === 'artifacts' ||
      root === 'share' ||
      (root === 'skills' && commandPath[1] === 'share'))
  ) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, orcaCloudAccountDisabledMessage())
  }
  if (
    !PERSONAL_PHASE1_SURFACES.externalTaskIntegrations &&
    (root === 'linear' || root === 'jira' || root === 'task' || root === 'tasks')
  ) {
    throw new RuntimeClientError(
      PHASE1_STRIPPED_SURFACE_CODE,
      externalTaskIntegrationsDisabledMessage()
    )
  }
  if (!PERSONAL_PHASE1_SURFACES.plugins && (root === 'plugin' || root === 'plugins')) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, pluginsDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.voiceDictation && (root === 'speech' || root === 'voice')) {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, voiceDictationDisabledMessage())
  }
  if (!PERSONAL_PHASE1_SURFACES.statsPage && root === 'stats') {
    throw new RuntimeClientError(PHASE1_STRIPPED_SURFACE_CODE, statsPageDisabledMessage())
  }
}
