import type {
  AiVaultDatabaseRowAgent,
  AiVaultDeleteSessionResult
} from '../../../shared/ai-vault/contracts/ai-vault-session-deletion'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { OPENCODE_DELETE_SESSION_ID_PATTERN } from './session-delete-command'

export type OpenCodeHostSessionDeleteArgs = {
  agent: AiVaultDatabaseRowAgent
  filePath: string
  sessionId?: string
  executionHostId?: ExecutionHostId
  wslHomeDirs: readonly string[]
}

export async function deleteHostOpenCodeSession(
  args: OpenCodeHostSessionDeleteArgs
): Promise<AiVaultDeleteSessionResult> {
  return { outcome: 'rejected', agent: args.agent, reason: 'path-outside-known-roots' }
}

export function resolveOpenCodeSessionRow(
  filePath: string,
  sessionId: string | undefined
): { dbPath: string; sessionId: string } | null {
  const trimmed = filePath.trim()
  if (!trimmed) {
    return null
  }
  const requestedSessionId = sessionId?.trim()
  if (!requestedSessionId) {
    const separatorIndex = trimmed.lastIndexOf('#')
    if (separatorIndex <= 0 || separatorIndex === trimmed.length - 1) {
      return null
    }
    const parsed = {
      dbPath: trimmed.slice(0, separatorIndex),
      sessionId: trimmed.slice(separatorIndex + 1)
    }
    return OPENCODE_DELETE_SESSION_ID_PATTERN.test(parsed.sessionId) ? parsed : null
  }
  if (!OPENCODE_DELETE_SESSION_ID_PATTERN.test(requestedSessionId)) {
    return null
  }
  return { dbPath: trimmed, sessionId: requestedSessionId }
}
