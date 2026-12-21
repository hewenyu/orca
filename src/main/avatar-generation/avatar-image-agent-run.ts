// One short, separate agent run that makes a single avatar image, outside the user's chats.
import { mkdtemp } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AvatarGenerationFailure,
  AvatarImageAgent,
  GeneratedAvatarImage
} from '../../shared/avatar-generation/avatar-generation-contract'
import { removeTree } from '../../shared/file-write/windows-transient-lock-removal'
import {
  findSourceControlAgentBinary,
  spawnSourceControlAgent
} from '../text-generation/execution/source-control-agent-launch'
import { killSourceControlAgentProcess } from '../text-generation/execution/source-control-agent-termination'
import {
  cleanupOwnedAntigravityConversations,
  readOwnedAntigravityAvatarImage
} from './antigravity-avatar-conversation-cleanup'
import {
  ownedAntigravityConversationIds,
  snapshotAntigravityPreRun,
  type AntigravityPreRunSnapshot
} from './antigravity-avatar-conversation-containment'
import {
  containedAvatarImagesInDirectory,
  readContainedAvatarImage
} from './avatar-image-file-read'
import {
  agentErrorText,
  agentReplyText,
  classifyAvatarAgentFailure,
  codexThreadId
} from './avatar-image-agent-output'

// Image tools take 30 to 60 s; a stuck run is stopped well before the user gives up on it.
const AVATAR_RUN_TIMEOUT_MS = 4 * 60_000
const MAX_OUTPUT_CHARS = 2 * 1024 * 1024

type AgentExit =
  | { kind: 'exit'; code: number | null; stdout: string; stderr: string }
  | { kind: 'timed-out'; stdout: string }
  | { kind: 'error'; stdout: string }

export type AvatarRunOutcome =
  | { ok: true; image: GeneratedAvatarImage }
  | { ok: false; error: AvatarGenerationFailure }

const AGENT_BINARIES: Record<AvatarImageAgent, string> = {
  codex: 'codex',
  antigravity: 'agy'
}

// agy makes images only through its built-in image-generator subagent, which saves under its own home.
const ANTIGRAVITY_IMAGE_STEER =
  'Use the image-generator subagent for this and wait for it to finish. Do not copy, move or save the image yourself.'

function agentArgs(agent: AvatarImageAgent, cwd: string, prompt: string): string[] {
  if (agent === 'codex') {
    // Read-only: the image tool saves under CODEX_HOME by itself; the run needs no shell or writes.
    // Low effort makes the same picture about a fifth faster than a high default.
    return [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--ephemeral',
      '-s',
      'read-only',
      '-c',
      'model_reasoning_effort="low"',
      '-C',
      cwd,
      '-'
    ]
  }
  return [
    '-p',
    `${ANTIGRAVITY_IMAGE_STEER} ${prompt}`,
    '--no-server',
    '--output-format',
    'stream-json',
    '--print-timeout',
    '230s'
  ]
}

function codexImagesDir(stdout: string, env: NodeJS.ProcessEnv | undefined): string | null {
  const threadId = codexThreadId(stdout)
  // The child's own env decides its home: a prepared env may drop an inherited CODEX_HOME.
  const childEnv = env ?? process.env
  const codexHome = childEnv.CODEX_HOME ?? join(childEnv.HOME ?? homedir(), '.codex')
  return threadId ? join(codexHome, 'generated_images', threadId) : null
}

async function readGeneratedImage(
  agent: AvatarImageAgent,
  stdout: string,
  env: NodeJS.ProcessEnv | undefined,
  antigravitySnapshot: AntigravityPreRunSnapshot | null,
  antigravityOwnedIds: readonly string[]
): Promise<GeneratedAvatarImage | null> {
  if (agent === 'antigravity') {
    return antigravitySnapshot
      ? readOwnedAntigravityAvatarImage(antigravitySnapshot, antigravityOwnedIds)
      : null
  }
  const directory = codexImagesDir(stdout, env)
  const candidates = directory ? await containedAvatarImagesInDirectory(directory) : []
  for (const candidate of candidates) {
    const image = await readContainedAvatarImage(candidate).catch(() => null)
    if (image) {
      return image
    }
  }
  return null
}

/** Runs the agent once in an empty temp folder; `signal` stops it and its process tree. */
export async function runAvatarImageAgent(input: {
  agent: AvatarImageAgent
  prompt: string
  env: NodeJS.ProcessEnv | undefined
  signal: AbortSignal
}): Promise<AvatarRunOutcome> {
  const { agent, prompt, env, signal } = input
  if (signal.aborted) {
    return { ok: false, error: 'canceled' }
  }
  const cwd = await mkdtemp(join(tmpdir(), 'orca-avatar-'))
  let cleanup: string[] = []
  let antigravitySnapshot: AntigravityPreRunSnapshot | null = null
  let antigravityOwnedIds: string[] = []
  try {
    if (agent === 'antigravity') {
      // Snapshot pre-existing conversations before spawning agy so only newly created ones are owned.
      antigravitySnapshot = await snapshotAntigravityPreRun(env)
      if (!antigravitySnapshot.ok) {
        return { ok: false, error: 'failed' }
      }
    }
    const launch = { cwd, env, useCwdForNative: true }
    const binary = await findSourceControlAgentBinary({
      ...launch,
      binary: AGENT_BINARIES[agent],
      signal
    }).catch((error: unknown) => (signal.aborted ? null : Promise.reject(error)))
    // An abort before the spawn has no listener to hear it.
    if (signal.aborted) {
      return { ok: false, error: 'canceled' }
    }
    if (!binary) {
      return { ok: false, error: 'failed' }
    }
    const exit = await new Promise<AgentExit>((resolve) => {
      let child: ReturnType<typeof spawnSourceControlAgent>
      try {
        child = spawnSourceControlAgent({
          ...launch,
          binary,
          args: agentArgs(agent, cwd, prompt),
          stdinMode: agent === 'codex' ? 'pipe' : 'ignore'
        })
      } catch (error) {
        console.error('[avatar-generation] Failed to start the image agent:', error)
        resolve({ kind: 'error', stdout: '' })
        return
      }
      let stdout = ''
      let stderr = ''
      let done = false
      const stop = (): Promise<void> =>
        killSourceControlAgentProcess(child).catch((error: unknown) => {
          console.error('[avatar-generation] Failed to stop the image agent:', error)
        })
      // Cleanup follows the stop, so a dying agent can't write into a folder being removed.
      const timer = setTimeout(() => {
        void stop().then(() => finish({ kind: 'timed-out', stdout }))
      }, AVATAR_RUN_TIMEOUT_MS)
      const onAbort = (): void => void stop()
      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) {
        void stop()
      }
      function finish(value: AgentExit): void {
        if (done) {
          return
        }
        done = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      }
      // Decoded per stream, so a character split across chunks stays whole (paths can be non-ASCII).
      child.stdout?.setEncoding('utf8')
      child.stderr?.setEncoding('utf8')
      child.stdout?.on('data', (chunk: string) => {
        if (stdout.length < MAX_OUTPUT_CHARS) {
          stdout += chunk
        }
      })
      child.stderr?.on('data', (chunk: string) => {
        if (stderr.length < MAX_OUTPUT_CHARS) {
          stderr += chunk
        }
      })
      child.on('error', (error: Error) => {
        if (!('code' in error) || error.code !== 'ENOENT') {
          console.error('[avatar-generation] Image agent failed:', error)
        }
        finish({ kind: 'error', stdout })
      })
      child.on('close', (code: number | null) => finish({ kind: 'exit', code, stdout, stderr }))
      if (agent === 'codex') {
        child.stdin?.on?.('error', () => {})
        child.stdin?.end(prompt)
      }
    })
    const codexDir = agent === 'codex' ? codexImagesDir(exit.stdout, env) : null
    if (agent === 'antigravity' && antigravitySnapshot) {
      antigravityOwnedIds = ownedAntigravityConversationIds(exit.stdout, antigravitySnapshot)
    }
    cleanup = codexDir ? [codexDir] : []
    if (signal.aborted) {
      return { ok: false, error: 'canceled' }
    }
    if (exit.kind === 'error') {
      return { ok: false, error: 'failed' }
    }
    if (exit.kind === 'timed-out') {
      return { ok: false, error: 'timed-out' }
    }
    const image = await readGeneratedImage(
      agent,
      exit.stdout,
      env,
      antigravitySnapshot,
      antigravityOwnedIds
    ).catch(() => null)
    if (image) {
      return { ok: true, image }
    }
    const errorText = `${agentErrorText(exit.stdout)}\n${exit.stderr}`
    if (exit.code !== 0) {
      return { ok: false, error: classifyAvatarAgentFailure(errorText) }
    }
    if (/\bREFUSED\b/.test(agentReplyText(exit.stdout))) {
      return { ok: false, error: 'no-image' }
    }
    const failure = classifyAvatarAgentFailure(errorText)
    return { ok: false, error: failure === 'failed' ? 'no-image' : failure }
  } finally {
    if (agent === 'antigravity' && antigravitySnapshot && antigravityOwnedIds.length > 0) {
      await cleanupOwnedAntigravityConversations(antigravitySnapshot, antigravityOwnedIds).catch(
        () => {}
      )
    }
    for (const directory of [cwd, ...cleanup]) {
      void removeTree(directory).catch(() => {})
    }
  }
}
