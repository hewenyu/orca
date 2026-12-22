import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  directoryTranscriptImport,
  type StructuredAgentTranscriptImport
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import {
  agentSessionAccountHomePath,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { ANTIGRAVITY_ACP_HOME } from '../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'
import { hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { isDiscoverableSessionFile } from '../ai-vault/discovery/session-file-discovery'
import { isAntigravitySessionSlotTranscriptPath } from '../ai-vault/scanners/antigravity/session-scanner-antigravity-paths'
import { ANTIGRAVITY_SESSION_SLOT_SOURCE } from '../ai-vault/scanners/antigravity/session-scanner-antigravity-sources'
import { isTranscriptFile } from '../native-chat/transcript-discovery/transcript-file-presence'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import {
  ANTIGRAVITY_AGY_CHAT_HOME_FOLDER,
  antigravityOrcaHomeFolder,
  antigravitySessionSlotDir,
  resolveAntigravitySessionSlot
} from './antigravity-legacy-paths'
import { isAntigravityHostAccountHome } from './antigravity-local-home'
import {
  antigravitySessionSlotRoots,
  findInAntigravitySlots
} from './antigravity-session-slot-lookup'

/** agy keeps terminal conversations here; the host's `agy acp` reads and writes the same store. */
const AGY_CONVERSATION_FOLDER = 'antigravity-cli'
// agy may compact transcript.jsonl; the full transcript keeps every step.
const FULL_TRANSCRIPT = 'transcript_full.jsonl'
const COMPACT_TRANSCRIPT = 'transcript.jsonl'
const CONVERSATION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/

const isAgyHome = (path: string) => isAntigravityHostAccountHome({ variable: 'GEMINI_HOME', path })
const isAgyOrcaChatHome = (path: string) =>
  antigravityOrcaHomeFolder({ variable: 'GEMINI_HOME', path }) === ANTIGRAVITY_AGY_CHAT_HOME_FOLDER

async function findTranscriptInStore(store: string, id: string): Promise<string | null> {
  if (!CONVERSATION_ID.test(id)) {
    return null
  }
  const logs = join(store, 'brain', id, '.system_generated', 'logs')
  for (const name of [FULL_TRANSCRIPT, COMPACT_TRANSCRIPT]) {
    if (await isTranscriptFile(join(logs, name))) {
      return join(logs, name)
    }
  }
  return null
}

async function findAntigravitySlotTranscript(dataDir: string, id: string): Promise<string | null> {
  if (!CONVERSATION_ID.test(id)) {
    return null
  }
  let fallback: string | null = null
  const hit = await findInAntigravitySlots(dataDir, async (dir) => {
    const transcript = await findTranscriptInStore(dir, id)
    if (!transcript) {
      return null
    }
    const migrating = await lstat(join(dir, 'conversations', `${id}.db.migrating`)).then(
      () => true,
      () => false
    )
    return migrating ? ((fallback ??= transcript), null) : transcript
  })
  return hit ?? fallback
}

const directories = directoryTranscriptImport({
  conversationStore: ({ accountHomePath }) =>
    isAgyHome(accountHomePath)
      ? join(accountHomePath, AGY_CONVERSATION_FOLDER)
      : isAgyOrcaChatHome(accountHomePath)
        ? join(accountHomePath, ANTIGRAVITY_ACP_HOME)
        : null,
  // Only the host's own agy can open them, so an adopted chat pins agy's home and runs `agy acp`;
  // a missing, outdated or signed-out agy then fails the chat's start like any host chat.
  // HOME (Git Bash, MSYS) can differ from the USERPROFILE home agy itself uses on Windows.
  accountHomeCandidates: ({ selectedAccountHomePath }) => [
    ...new Set([
      ...(isAgyHome(selectedAccountHomePath) ? [selectedAccountHomePath] : []),
      join(homedir(), '.gemini')
    ])
  ],
  findTranscript: async ({ providerSessionId, store }) =>
    (await findTranscriptInStore(store, providerSessionId)) ??
    (hasAppEnvironment()
      ? findAntigravitySlotTranscript(getProfileUserDataPath(), providerSessionId)
      : null)
})

async function admitInStoreOrSlot(store: string, transcriptPath: string): Promise<string | null> {
  const direct = await directories.admitTranscriptPath({ store, transcriptPath })
  const name = basename(transcriptPath)
  if (direct || !hasAppEnvironment() || (name !== FULL_TRANSCRIPT && name !== COMPACT_TRANSCRIPT)) {
    return direct
  }
  for (const root of antigravitySessionSlotRoots(getProfileUserDataPath())) {
    const [admitted, realRoot] = await Promise.all([
      directories.admitTranscriptPath({ store: root, transcriptPath }),
      realpath(root).catch(() => null)
    ])
    if (
      admitted &&
      realRoot &&
      isDiscoverableSessionFile(ANTIGRAVITY_SESSION_SLOT_SOURCE, realRoot, admitted)
    ) {
      return admitted
    }
  }
  return null
}

export const ANTIGRAVITY_TRANSCRIPT_IMPORT: StructuredAgentTranscriptImport = {
  ...directories,
  // An archived slot can be inspected where it was saved. New imports use agy's own store.
  accountHomeCandidates: async (input) => {
    const selectedPath = agentSessionAccountHomePath(input.selectedAccountHome) ?? ''
    if (isAgyOrcaChatHome(selectedPath)) {
      const path = input.transcriptPath
      const id = input.providerSessionId
      if (
        path
          ? isAntigravitySessionSlotTranscriptPath(path)
          : !id ||
            !(await findTranscriptInStore(join(homedir(), '.gemini', AGY_CONVERSATION_FOLDER), id))
      ) {
        return [input.selectedAccountHome]
      }
    }
    return directories.accountHomeCandidates(input)
  },
  // A hook may name the compact transcript; import the full one beside it when it exists.
  admitTranscriptPath: async (input) => {
    const admitted = await admitInStoreOrSlot(input.store, input.transcriptPath)
    if (!admitted || basename(admitted) !== COMPACT_TRANSCRIPT) {
      return admitted
    }
    const full = join(dirname(admitted), FULL_TRANSCRIPT)
    // An unreadable full transcript leaves the admitted compact one.
    return (await isTranscriptFile(full).catch(() => false))
      ? ((await admitInStoreOrSlot(input.store, full)) ?? admitted)
      : admitted
  }
}

/** Looks up an Antigravity chat's transcript in its per-session slot first, falling back to canonical store. */
export async function findAntigravitySessionTranscript(input: {
  sessionId: string
  providerSessionId: string
  accountHome: AgentSessionAccountHome
  launchEnv: NodeJS.ProcessEnv
  dataDirectory?: string
}): Promise<string | null> {
  const canonicalStore = ANTIGRAVITY_TRANSCRIPT_IMPORT.conversationStore({
    accountHome: input.accountHome,
    launchEnv: input.launchEnv
  })
  const dataDir = input.dataDirectory ?? getProfileUserDataPath()
  const geminiDir = agentSessionAccountHomePath(input.accountHome)
  const stores = [
    ...new Set([
      antigravitySessionSlotDir(dataDir, input.sessionId),
      ...(geminiDir
        ? [resolveAntigravitySessionSlot(dataDir, input.sessionId, geminiDir).slotDir]
        : []),
      ...(canonicalStore ? [canonicalStore] : [])
    ])
  ]
  for (const store of stores) {
    const found = await findTranscriptInStore(store, input.providerSessionId)
    if (found) {
      return found
    }
  }
  return null
}
