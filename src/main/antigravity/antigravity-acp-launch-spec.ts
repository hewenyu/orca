import {
  compareAppVersions,
  isValidAppVersion
} from '../../shared/app-lifecycle/identity/app-version'
import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { windowsLocalAppDataBinDirectories } from '../acp/launch/acp-windows-install-directories'
import { ANTIGRAVITY_ACP_DIALECT } from '../acp/acp-dialects/antigravity-dialect'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { ANTIGRAVITY_TRANSCRIPT_IMPORT } from './antigravity-transcript-import'
import { forgetReconcileCacheEntry } from './antigravity-transcript-reconcile-cache'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { deliverAntigravityInstructions } from '../acp/launch/acp-instructions'
import { antigravityOrcaHostSessionMeta } from './antigravity-orca-host-prompt'
import { observeAntigravityChildSessions } from './antigravity-child-session-observer'
import { AGY_CONVERSATION_BACKEND } from './agy-conversation-backend'
import {
  AGY_SKIP_PERMISSIONS_FLAG,
  ANTIGRAVITY_HOST_ACP_MINIMUM_VERSION,
  antigravityHostAccountHome,
  isAntigravityHostAccountHome
} from './antigravity-local-home'
import { antigravityUserHome } from './antigravity-chat-user-skills'
import {
  antigravityOwnPermissionGrantsFullAccess,
  readAntigravityConfiguredModel,
  resolveAntigravityUserLaunchArgs
} from './antigravity-cli-settings'
import { resolveAntigravityProcessCwd } from './antigravity-process-cwd'
import { readAntigravityOwnHttpMcpServers } from './antigravity-own-mcp-servers'
import { classifyAntigravityAuthError } from './antigravity-oauth-network-error'

const ANTIGRAVITY_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['antigravity'],
  rowSessionId: (link) => link.handle.nativeId,
  // agy parses Go flags, so a single dash and `--flag=value` spell the same option.
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: [],
      markers: ['--conversation', '-conversation']
    })
}

// An alternate-case updater flag on Windows would shadow the configured uppercase entry. A
// GEMINI_API_KEY is left alone: agy uses it only where its own settings pick a key provider.
function scrubAgyHostEnvironment(
  env: Record<string, string>,
  inherited: NodeJS.ProcessEnv
): string[] {
  if (process.platform !== 'win32') {
    return []
  }
  const removed = [...new Set([...Object.keys(env), ...Object.keys(inherited)])].filter(
    (key) =>
      key.toUpperCase() === 'AGY_CLI_DISABLE_AUTO_UPDATE' && key !== 'AGY_CLI_DISABLE_AUTO_UPDATE'
  )
  for (const key of removed) {
    delete env[key]
  }
  return removed
}

const ANTIGRAVITY_AGY_LAUNCH_SPEC = {
  agent: 'antigravity',
  command: 'agy',
  args: ({ fullAccess, additionalDirs = [], version }) => [
    'acp',
    // One ACP connection per chat. Recent agy also isolates sessions inside that process.
    ...(version && isValidAppVersion(version) && compareAppVersions(version, '1.6.1') >= 0
      ? ['--process-per-session']
      : []),
    ...(fullAccess ? [AGY_SKIP_PERMISSIONS_FLAG] : []),
    ...additionalDirs.flatMap((dir) => ['--add-dir', dir])
  ],
  userLaunchArgs: (tokens, env, cwd) =>
    resolveAntigravityUserLaunchArgs(tokens, antigravityUserHome(env), process.platform, cwd),
  ownPermissionGrantsFullAccess: (env) => antigravityOwnPermissionGrantsFullAccess(env),
  configuredModel: (env) => readAntigravityConfiguredModel(env),
  // Match terminal launches, since a background updater steals focus on Windows (#27390)
  // and can replace agy mid-probe.
  env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
  processCwd: ({ cwd, env }) => resolveAntigravityProcessCwd(cwd, env),
  scrubEnvironment: scrubAgyHostEnvironment,
  dialect: { ...ANTIGRAVITY_ACP_DIALECT, signInAccount: 'system' },
  classifyAuthError: classifyAntigravityAuthError,
  loginCommand: agentSessionSetupFor('antigravity')?.loginCommand ?? [],
  // Only create a listing session if the CLI can delete it. Otherwise use live chat options.
  modelDiscovery: {
    kind: 'session',
    listingNamesConfiguredModel: false,
    inPrivateFolder: true,
    listsOnDemand: true,
    listsCommandsInChatFolder: true
  },
  modelConfigFiles: ({ env, homePath }) => [
    join(antigravityUserHome(env) || homePath, '.gemini', 'antigravity-cli', 'settings.json')
  ],
  account: {
    pin: { accountHomeVariable: 'GEMINI_HOME' },
    resolve: async ({ launchEnv }) => antigravityHostAccountHome(antigravityUserHome(launchEnv)),
    environment: (home, env) => {
      if (!isAntigravityHostAccountHome(home)) {
        throw new Error("this chat runs on the host's agy")
      }
      return env
    }
  },
  minimumVersions: [ANTIGRAVITY_HOST_ACP_MINIMUM_VERSION],
  installDirectories: ({ env, homePath }) => [
    ...(process.platform === 'win32'
      ? windowsLocalAppDataBinDirectories(env, homePath, 'agy')
      : []),
    join(homePath, '.gemini', 'bin'),
    join(homePath, '.local', 'bin')
  ],
  // agy has no full-access mode; its flag skips most checks and Orca answers the rest in full access.
  permissionModeConfig: {
    values: {
      ask: 'default',
      'accept-edits': 'accept-edits',
      auto: 'auto',
      'full-access': 'default'
    },
    fullAccessAtLaunch: true,
    fullAccessAnswersRequests: true,
    checkAutoOffered: true
  },
  instructions: deliverAntigravityInstructions,
  // Sent on session/new only; acpSessionOpenFields drops resolved antigravity.systemPrompt on reopen (#53195).
  resolveSessionMeta: async ({ initialized }) => antigravityOrcaHostSessionMeta(initialized),
  ownMcpServers: readAntigravityOwnHttpMcpServers,
  directBridgedMcp: true,
  // `agy` runs text after `/compact` as another turn, so leave compactionInstructions off.
  compaction: true,
  reconcileAtRestHistory: async (input) =>
    (await import('./antigravity-transcript-reconcile')).reconcileAntigravityTranscriptHistory(
      input
    ),
  forgetAtRestHistory: forgetReconcileCacheEntry,
  transcriptImport: ANTIGRAVITY_TRANSCRIPT_IMPORT,
  observeChildSessions: observeAntigravityChildSessions,
  sessionHistory: ANTIGRAVITY_SESSION_HISTORY,
  privateTempDirectory: true,
  // `session/load` replays the whole conversation, which the chat already holds.
  resumePreference: 'resume',
  conversationBackend: AGY_CONVERSATION_BACKEND,
  keepsEverySession: true
} satisfies AcpLaunchSpec

export const ANTIGRAVITY_LAUNCH_SPEC = {
  ...ANTIGRAVITY_AGY_LAUNCH_SPEC,
  hostBackend: {
    spec: ANTIGRAVITY_AGY_LAUNCH_SPEC,
    pins: isAntigravityHostAccountHome,
    ownLogin: isAntigravityHostAccountHome,
    select: async (input) => antigravityHostAccountHome(input.homePath)
  }
} satisfies AcpLaunchSpec
