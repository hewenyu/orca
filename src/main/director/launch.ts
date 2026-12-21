import { randomUUID } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import { processEnvWithoutAgentSession } from '../../shared/agent-launch/startup/parent-agent-session-env'
import { getAgentLaunchCommandToken } from '../../shared/agent-launch/startup/agent-command-line-intent'
import {
  buildAntigravityGenerationInput,
  parseAntigravityGenerationOutput
} from '../../shared/text-generation/output/antigravity-generation-stream'
import type { Slot, SlotLaunch } from '../../shared/director/team'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import {
  findSourceControlAgentBinary,
  spawnSourceControlAgent
} from '../text-generation/execution/source-control-agent-launch'
import { killSourceControlAgentProcess } from '../text-generation/execution/source-control-agent-termination'

export type TurnRequest = {
  slot: Slot
  launch: SlotLaunch
  role: 'plan' | 'edit' | 'review' | 'worker'
  prompt: string
  signal: AbortSignal
}
export type RunTurn = (turn: TurnRequest) => Promise<string>

export function buildInvocation(launch: SlotLaunch, prompt: string) {
  const { harness, args } = launch
  if (
    args.some(
      (arg) =>
        /^(?:--?|\/)(?:remote(?:-.+)?|server|hub|project|resume(?:-.+)?|continue|conversation|session-id|fork-session|input-format|output-format|cd)(?:=|$)/i.test(
          arg
        ) ||
        arg === '--' ||
        (harness === 'codex' && (arg.startsWith('-C') || arg === 'resume' || arg === 'fork')) ||
        (harness !== 'codex' && /^-(?:r|c|i|p)(?:=|$)/.test(arg))
    )
  ) {
    throw new Error('Slot arguments cannot change the local workspace, session or transport.')
  }
  switch (harness) {
    case 'agy':
      // Start an independent embedded server for this turn, even when another agy is active.
      return {
        args: [
          ...args,
          '--no-server',
          '--print=',
          '--input-format=stream-json',
          '--output-format=stream-json'
        ],
        stdin: buildAntigravityGenerationInput(prompt)
      }
    case 'claude':
      return {
        args: [...args, '--print', '--no-session-persistence', '--output-format', 'text'],
        stdin: prompt
      }
    case 'codex':
      return {
        args: ['exec', ...args, '--ephemeral', '--skip-git-repo-check', '-'],
        stdin: prompt
      }
  }
}

function turnEnv(slot: Slot): NodeJS.ProcessEnv {
  const env = processEnvWithoutAgentSession()
  for (const key of Object.keys(env)) {
    const normalized = key.toUpperCase()
    if (
      (normalized.startsWith('ORCA_') && normalized !== 'ORCA_BACKGROUND_LAUNCH') ||
      normalized === 'ANTIGRAVITY_CONVERSATION_ID' ||
      normalized === 'ANTIGRAVITY_APP_DATA_DIR'
    ) {
      delete env[key]
    }
  }
  // Local wrappers can identify concurrent slots without sharing a CLI conversation or a dispatcher.
  env.ORCA_DIRECTOR_PARTICIPANT = '1'
  env.ORCA_SLOT_ID = slot.id
  env.ORCA_TURN_ID = randomUUID()
  env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true'
  return env
}

export function localTurnRunner(
  cwd: string,
  settings: () => Pick<GlobalSettings, 'agentCmdOverrides'>
): RunTurn {
  return async ({ slot, launch, prompt, signal }) => {
    signal.throwIfAborted()
    const invocation = buildInvocation(launch, prompt)
    const key = slot.harness === 'agy' ? 'antigravity' : slot.harness
    const command =
      launch.executable ||
      getAgentLaunchCommandToken(settings().agentCmdOverrides?.[key]) ||
      slot.harness
    const env = turnEnv(slot)
    const lookup = (binary: string) =>
      findSourceControlAgentBinary({
        binary,
        cwd,
        env,
        useCwdForNative: true,
        signal
      })
    const binary =
      (await lookup(command)) ?? (command === 'agy' ? await lookup('antigravity') : null)
    signal.throwIfAborted()
    if (!binary) {
      throw new Error(`Cannot find ${command}. Check the executable for ${slot.name}.`)
    }
    const child = spawnSourceControlAgent({
      binary,
      args: invocation.args,
      env,
      cwd,
      stdinMode: 'pipe',
      useCwdForNative: true
    })
    const output = await new Promise<string>((resolve, reject) => {
      const decoder = new StringDecoder('utf8')
      const errors = new StringDecoder('utf8')
      let stdout = ''
      let stderr = ''
      let bytes = 0
      let settled = false
      const stop = (error: Error) => {
        if (settled) {
          return
        }
        settled = true
        signal.removeEventListener('abort', abort)
        void killSourceControlAgentProcess(child).then(() => reject(error), reject)
      }
      const abort = () => stop(new Error('Stopped by user.'))
      signal.addEventListener('abort', abort, { once: true })
      child.on('error', stop)
      child.stdin?.on('error', stop)
      child.stderr?.on('error', stop)
      child.stdout?.on('error', stop)
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = (stderr + errors.write(chunk)).slice(-4096)
      })
      child.stdout?.on('data', (chunk: Buffer) => {
        bytes += chunk.byteLength
        if (bytes > 16 * 1024 * 1024) {
          stop(new Error(`${slot.name} exceeded the 16 MiB output limit.`))
        } else {
          stdout += decoder.write(chunk)
        }
      })
      child.once('close', (code: number | null) => {
        if (settled) {
          return
        }
        signal.removeEventListener('abort', abort)
        settled = true
        if (code !== 0 || child.outcomeLost) {
          const detail = (stderr + errors.end())
            .replace(/https?:\/\/\S+/g, '[url]')
            .trim()
            .slice(-800)
          reject(new Error(`${slot.name} exited (${code ?? 'interrupted'}). ${detail}`))
          return
        }
        resolve(stdout + decoder.end())
      })
      if (!child.stdin || !child.stdout) {
        stop(new Error('This harness requires piped input and output.'))
      } else {
        child.stdin.end(invocation.stdin)
      }
    })
    let result = output.trim()
    if (slot.harness === 'agy') {
      const parsed = parseAntigravityGenerationOutput(output)
      if (!parsed.ok) {
        throw new Error(parsed.error)
      }
      result = parsed.text.trim()
    }
    if (!result) {
      throw new Error(`${slot.name} returned an empty response.`)
    }
    if (result.length > 128_000) {
      throw new Error(
        `${slot.name} returned more than 128,000 characters. Request a shorter report.`
      )
    }
    return result
  }
}
