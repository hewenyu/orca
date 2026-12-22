import { isLegacyAgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { AgentSessionPreSpawnError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { resolveSessionFilePath } from '../../../native-chat/session-file-resolver'
import { joinClaudeProjectsPath } from '../../../native-chat/transcript-discovery/session-file-resolver-claude-probe'

// A restored session may have last run under a different local CLAUDE_CONFIG_DIR.
export function claudeLastLaunchedHome(record: AgentSessionRecord): string | undefined {
  const launched = record.launchedAccount?.accountHome
  return launched && isLegacyAgentSessionAccountHome(launched) ? launched.path : undefined
}

async function claudeTranscriptExists(input: {
  providerSessionId: string
  claudeConfigDir: string
  cwd?: string
  cwdBucketOnly?: boolean
}): Promise<boolean> {
  const path = await resolveSessionFilePath('claude', input.providerSessionId, {
    claudeProjectsDir: joinClaudeProjectsPath(input.claudeConfigDir, 'projects'),
    cwd: input.cwd,
    cwdBucketOnly: input.cwdBucketOnly
  })
  return path !== null
}

/** A stored leaf implies resume; refuse known history in another account instead of starting fresh. */
export async function claudeLaunchResumesTranscript(input: {
  leafUuid: string | null
  providerSessionId: string
  claudeConfigDir: string
  recordHome: string
  /** The home the chat last ran in, which may hold its transcript or rewind fork. */
  launchedHome?: string
  /** The launch cwd; Claude keeps its transcript in this folder's project bucket. */
  cwd?: string
  /** Claude's --session-id collision check reads only the cwd's bucket, so skip the every-bucket scan. */
  cwdBucketOnly?: boolean
  /** Ephemeral runs write no transcript, so a missing file starts fresh even with a saved leaf. */
  ephemeral?: boolean
  hasTranscript?: typeof claudeTranscriptExists
}): Promise<boolean> {
  const { providerSessionId, claudeConfigDir, cwd, cwdBucketOnly } = input
  const unchangedHome =
    input.recordHome === claudeConfigDir &&
    (!input.launchedHome || input.launchedHome === claudeConfigDir)
  if (!input.ephemeral && unchangedHome && input.leafUuid !== null) {
    return true
  }
  const hasTranscript = input.hasTranscript ?? claudeTranscriptExists
  if (await hasTranscript({ providerSessionId, claudeConfigDir, cwd, cwdBucketOnly })) {
    return true
  }
  if (input.leafUuid === null) {
    return false
  }
  const chatHomes = [input.recordHome, ...(input.launchedHome ? [input.launchedHome] : [])]
  for (const home of new Set(chatHomes.filter((home) => home !== claudeConfigDir))) {
    if (await hasTranscript({ providerSessionId, claudeConfigDir: home, cwd, cwdBucketOnly })) {
      throw new AgentSessionPreSpawnError(
        new Error('claude transcript is not in the selected account'),
        { reason: 'historyInOtherAccount' }
      )
    }
  }
  // Ephemeral runs write no transcript, so a saved leaf starts fresh when no home holds one.
  return input.leafUuid !== null && !input.ephemeral
}
