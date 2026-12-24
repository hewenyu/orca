// ACP has no standard channel for standing instructions; each agent takes them its own way.

import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { nativeChatScratchFolderName } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { nativeChatVisualsScratchNote } from '../../native-chat/conversation-files/native-chat-visuals-delivery'
import type { AcpLaunchSpec } from './acp-launch-contract'
import type { InitializeResponse } from '../generated/acp-protocol.generated'
import { acpAgentName } from '../session/acp-structured-agent-definitions'
import { removeFolderContextFile } from './acp-folder-context-file'
import { clearEarlierRunsOnce } from './acp-instructions-earlier-runs'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

/** What a launch adds so the agent's own system prompt carries the instructions. */
export type AcpInstructionsLaunch = {
  /** After the agent's own arguments. */
  args?: string[]
  env?: Record<string, string>
  /** `_meta` on `session/new`. */
  sessionMeta?: Record<string, unknown>
  /** Resume-only `_meta` for shared servers (e.g. per-chat visuals scratch path). */
  resumeSessionMeta?: Record<string, unknown>
  /** Whether the agent's `initialize` says it takes `sessionMeta`; a session it doesn't never opens. */
  takesSessionMeta?: (initialized: InitializeResponse) => boolean
  /** An agent that doesn't take `sessionMeta` starts without it instead of refusing to start. */
  sessionMetaOptional?: true
  /** Runs around every `session/new` and `session/load` in the session's folder; returns what undoes it. */
  aroundSessionOpen?: (cwd: string) => Promise<() => Promise<void>>
  /** Removes what this launch wrote once its child has exited or the launch is abandoned. */
  release?: () => Promise<void>
}

/** Opens a session with what `aroundSessionOpen` places there for the open. A failed undo never
 *  fails the open: an accepted reopen must not be replaced by a new session over it. */
export async function withAcpSessionOpen<T>(
  launch: Pick<AcpInstructionsLaunch, 'aroundSessionOpen'>,
  cwd: string,
  open: () => Promise<T>
): Promise<T> {
  const undo = await launch.aroundSessionOpen?.(cwd)
  try {
    return await open()
  } finally {
    await undo?.().catch((error: unknown) => {
      console.warn('[acp] removing what a session open placed failed', error)
    })
  }
}

export type AcpInstructionsDelivery = {
  /** Every start of the agent gives it the current text, a reopened conversation included;
   *  otherwise a reopened one keeps the text it began with. */
  eachStart: boolean
  withoutText?: true
  launch: AcpInstructionsLaunchInput
  /** Optional resume-only session `_meta` delivering a shared server's per-chat visuals scratch path. */
  resumeVisualsMeta?: (scratchFolder: string) => Record<string, unknown>
}

type AcpInstructionsLaunchInput = (input: {
  fullAccess?: boolean
  text: string
  /** Writes the text to a file only this host's user can read, and returns its path. */
  file: () => Promise<string>
  /** Writes `content` at `path` inside a folder of this chat's own that only this host's user can
   *  read, and returns the folder. */
  folder: (path: string, content: string) => Promise<string>
  /** Makes a new, empty folder only this host's user can read, for this launch, and returns its path. */
  emptyFolder: () => Promise<string>
  /** What the child will see, inherited values included. */
  env: Readonly<Record<string, string>>
  /** The folder the agent runs in, on this host. */
  cwd: string
  /** The launched program's version; null when its check could not tell. */
  version: string | null
}) => Promise<AcpInstructionsLaunch | null>

const keptWithSession = (launch: AcpInstructionsLaunchInput): AcpInstructionsDelivery => ({
  eachStart: false,
  launch
})

const AntigravitySystemPromptCapability = lazyZodSchema(() =>
  z.object({
    antigravity: z.object({ systemPrompt: z.object({ append: z.literal(true) }) })
  })
)

/** Whether the Antigravity server appends `_meta.antigravity.systemPrompt.append` to its system prompt. */
export function antigravityTakesSystemPrompt(initialized: InitializeResponse): boolean {
  return AntigravitySystemPromptCapability.safeParse(initialized.agentCapabilities?._meta).success
}

// agy keeps them with the session, so a reopened conversation keeps the preamble it began with,
// in a new process too (checked live on 1.5.20).
export const deliverAntigravityInstructions: AcpInstructionsDelivery = {
  ...keptWithSession(async ({ text, cwd }) => {
    // agy also reads the folder's GEMINI.md, where a bot that ran on Gemini CLI before moving to
    // Antigravity left Orca's copy of these instructions.
    await removeFolderContextFile(cwd, 'GEMINI.md', 'Gemini').catch(() => undefined)
    return {
      sessionMeta: { antigravity: { systemPrompt: { append: text } } },
      takesSessionMeta: antigravityTakesSystemPrompt
    }
  }),
  resumeVisualsMeta: (folder) => ({
    antigravity: { systemPrompt: { append: nativeChatVisualsScratchNote(folder) } }
  })
}

async function instructionsRoot(dataDirectory: string, sessionId: string): Promise<string> {
  const root = join(dataDirectory, 'acp-instructions')
  await clearEarlierRunsOnce(root, sessionId, (path) => rm(path, { recursive: true, force: true }))
  await mkdir(root, { recursive: true, mode: 0o700 })
  return root
}

// Replaced whole, so a running child of the same chat never reads a half-written file.
async function replaceFile(path: string, content: string): Promise<void> {
  const staged = `${path}.${randomUUID()}`
  await writeFile(staged, content, { mode: 0o600 })
  await rename(staged, path)
}

/** One file per chat, rewritten at each launch. */
export async function writeAcpInstructionsFile(
  dataDirectory: string,
  sessionId: string,
  text: string
): Promise<string> {
  const path = join(
    await instructionsRoot(dataDirectory, sessionId),
    `${nativeChatScratchFolderName(sessionId)}.md`
  )
  await replaceFile(path, text)
  return path
}

/** One folder per chat, its file rewritten at each launch; returns the folder. */
export async function writeAcpInstructionsFolder(
  dataDirectory: string,
  sessionId: string,
  path: string,
  content: string
): Promise<string> {
  const dir = join(
    await instructionsRoot(dataDirectory, sessionId),
    nativeChatScratchFolderName(sessionId)
  )
  const target = join(dir, path)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  await replaceFile(target, content)
  return dir
}

/** Removes a tree, unlinking links and junctions rather than descending into them (#1083). */
async function removeTreeKeepingLinkTargets(path: string): Promise<void> {
  const stats = await lstat(path).catch(() => null)
  if (!stats) {
    return
  }
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    await unlink(path).catch(() => undefined)
    return
  }
  for (const name of await readdir(path).catch(() => [])) {
    await removeTreeKeepingLinkTargets(join(path, name))
  }
  await rmdir(path).catch(() => undefined)
}

/** A new folder per launch, so a child still running from an earlier one keeps reading its own.
 *  Folders may link into the user's files, so clearing never follows a link (#1083). */
export async function makeAcpInstructionsFolder(
  dataDirectory: string,
  sessionId: string
): Promise<string> {
  const root = join(dataDirectory, 'acp-instructions-folders')
  const name = `${nativeChatScratchFolderName(sessionId)}-${randomUUID()}`
  await clearEarlierRunsOnce(root, sessionId, removeTreeKeepingLinkTargets, name)
  const path = join(root, name)
  await mkdir(path, { recursive: true, mode: 0o700 })
  return path
}

/** Null for a session without instructions; throws when the agent cannot take them, so the session
 *  never starts without them. */
export async function acpLaunchInstructions(
  spec: Pick<AcpLaunchSpec, 'agent' | 'instructions'>,
  dataDirectory: string,
  input: {
    sessionId: string
    text: string | null
    fullAccess?: boolean
    env: Readonly<Record<string, string>>
    cwd: string
    version?: string | null
  }
): Promise<AcpInstructionsLaunch | null> {
  const text = input.text ?? ''
  if (!text && !spec.instructions?.withoutText) {
    return null
  }
  const delivered = await spec.instructions?.launch({
    text,
    fullAccess: input.fullAccess,
    env: input.env,
    cwd: input.cwd,
    file: () => writeAcpInstructionsFile(dataDirectory, input.sessionId, text),
    folder: (path, content) =>
      writeAcpInstructionsFolder(dataDirectory, input.sessionId, path, content),
    emptyFolder: () => makeAcpInstructionsFolder(dataDirectory, input.sessionId),
    version: input.version ?? null
  })
  if (!delivered) {
    throw new Error(
      `${acpAgentName(spec.agent)} cannot take this chat's standing instructions, so it did not start`
    )
  }
  return delivered
}
