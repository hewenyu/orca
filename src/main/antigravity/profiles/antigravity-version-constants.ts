import { homedir } from 'node:os'
import { join } from 'node:path'
import { TUI_AGENT_CONFIG } from '../../../shared/agent-launch/catalog/tui-agent-config'
import { resolveCommandOnLocalPath } from '../../ipc/command-path/command-path-resolver'

export const ANTIGRAVITY_PROBE_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } as const
export const ANTIGRAVITY_MIN_UNIFIED_SESSION_VERSION = '1.5.30'
export const ANTIGRAVITY_VERSION_TIMEOUT_MS = 5_000

export function antigravityCommandName(): string {
  return TUI_AGENT_CONFIG.antigravity.detectCmd
}

export function resolveAntigravityHostHome(
  env: NodeJS.ProcessEnv,
  _platform?: NodeJS.Platform
): string {
  return env.HOME ?? homedir()
}

export function buildAntigravityHostProbeEnv(
  baseEnv: NodeJS.ProcessEnv,
  _platform?: NodeJS.Platform
): NodeJS.ProcessEnv {
  return { ...baseEnv, ...ANTIGRAVITY_PROBE_ENV }
}

export async function resolveAntigravityHostProgram(
  command: string,
  options: {
    platform: NodeJS.Platform
    env: NodeJS.ProcessEnv
    resolveCommand?: typeof resolveCommandOnLocalPath
  }
): Promise<string | null> {
  const homePath = resolveAntigravityHostHome(options.env, options.platform)
  const existing = (options.env.PATH ?? '').split(':').filter(Boolean)
  const localBin = join(homePath, '.local', 'bin')
  const env = existing.includes(localBin)
    ? options.env
    : { ...options.env, PATH: [...existing, localBin].join(':') }
  return (options.resolveCommand ?? resolveCommandOnLocalPath)(command, {
    platform: options.platform,
    env
  })
}
