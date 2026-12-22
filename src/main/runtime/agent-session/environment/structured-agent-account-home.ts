import { getSystemCodexHomePath } from '../../../codex/configuration/homes/codex-home-paths'
import { resolveAbsoluteDirOverride } from '../../../../shared/file-access/absolute-dir-override'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Chat launches and model discovery must agree on the CLI's configuration directory.

export type StructuredClaudeAccountHomeDeps = {
  launchEnv: NodeJS.ProcessEnv
  wslDistro: string | null
  purpose?: 'identity'
  getClaudeConfigDirectory: (
    target: { runtime: 'host' } | { runtime: 'wsl'; wslDistro: string }
  ) => string | null | undefined
}

export async function resolveStructuredClaudeAccountHomePath(
  deps: StructuredClaudeAccountHomeDeps
): Promise<string> {
  return (
    deps.launchEnv.CLAUDE_CONFIG_DIR?.trim() ||
    deps
      .getClaudeConfigDirectory(
        deps.wslDistro ? { runtime: 'wsl', wslDistro: deps.wslDistro } : { runtime: 'host' }
      )
      ?.trim() ||
    join(homedir(), '.claude')
  )
}

export type StructuredCodexAccountHomeDeps = {
  launchEnv: NodeJS.ProcessEnv
  /** Resolve create-prepared or side-effect-free read homes identically; null selects env/system defaults. Reads must not sync homes or clear selections. */
  resolveLaunchHome:
    | ((input: { launchEnv: NodeJS.ProcessEnv }) => string | null | Promise<string | null>)
    | null
}

export async function resolveStructuredCodexAccountHomePath(
  deps: StructuredCodexAccountHomeDeps
): Promise<string> {
  // A create has no process yet, so the current selection is what it must follow.
  const resolvedHome = await deps.resolveLaunchHome?.({ launchEnv: deps.launchEnv })
  const configuredHome = deps.launchEnv.CODEX_HOME
  return (
    resolvedHome?.trim() ||
    (deps.resolveLaunchHome ? getSystemCodexHomePath() : configuredHome?.trim()) ||
    getSystemCodexHomePath()
  )
}

/** Account home from the launch overlay over the runtime env, then the user-home default. */
export function resolveStructuredEnvAccountHomePath(input: {
  launchEnv: NodeJS.ProcessEnv
  variable: string
  /** `env` has the runtime env as its prototype: spreading it or Object.keys drops host values. */
  defaultPath: (homePath: string, env: NodeJS.ProcessEnv) => string
  homePath?: string
}): string {
  const env: NodeJS.ProcessEnv = Object.assign(Object.create(process.env), input.launchEnv)
  return resolveAbsoluteDirOverride(
    env[input.variable],
    input.defaultPath(input.homePath ?? homedir(), env)
  )
}
