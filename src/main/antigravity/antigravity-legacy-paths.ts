// Existing transcripts can live under earlier chat homes. Resolving their paths must not start an account service.
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { nativeChatScratchFolderName } from '../native-chat/conversation-files/native-chat-scratch-folder'
import { ANTIGRAVITY_CHAT_HOME_FOLDER } from './antigravity-chat-home'

export const ANTIGRAVITY_AGY_CHAT_HOME_FOLDER = 'antigravity-agy-chat'
const VARIABLE = 'GEMINI_HOME'
const ORCA_HOME_FOLDERS = [ANTIGRAVITY_AGY_CHAT_HOME_FOLDER, ANTIGRAVITY_CHAT_HOME_FOLDER]

export function antigravityAgyOrcaAccountHome(stateDirectory: string): AgentSessionAccountHome {
  return { variable: VARIABLE, path: join(stateDirectory, ANTIGRAVITY_AGY_CHAT_HOME_FOLDER) }
}

/** The Orca home `home` is: this one, or the one Orca's retired server kept its chats in, which
 *  agy reads in place. */
export function antigravityOrcaHomeFolder(home: AgentSessionAccountHome): string | null {
  if (!isLegacyAgentSessionAccountHome(home) || home.variable !== VARIABLE) {
    return null
  }
  const name = home.path.split(/[\\/]+/).findLast(Boolean)
  return name && ORCA_HOME_FOLDERS.includes(name) ? name : null
}

export function isAntigravityAgyOrcaAccountHome(home: AgentSessionAccountHome): boolean {
  return antigravityOrcaHomeFolder(home) !== null
}

export const antigravitySessionSlotsRoot = (dataDirectory: string): string =>
  join(dataDirectory, 'agy-sessions')

export const antigravitySessionSlotDir = (dataDirectory: string, sessionId: string) =>
  join(antigravitySessionSlotsRoot(dataDirectory), nativeChatScratchFolderName(sessionId))

/** Resolves `--app-data-dir` for `agy` (joined beneath `--gemini-dir` even when absolute). */
export function resolveAntigravitySessionSlot(dataDir: string, sessionId: string, gemini: string) {
  const [desired, resolvedGemini] = [
    resolve(antigravitySessionSlotDir(dataDir, sessionId)),
    resolve(gemini)
  ]
  const rel = relative(resolvedGemini, desired)
  if (!isAbsolute(rel)) {
    return { appDataArg: rel || '.', slotDir: desired }
  }
  const hash = basename(desired)
  return { appDataArg: join('sessions', hash), slotDir: join(resolvedGemini, 'sessions', hash) }
}
