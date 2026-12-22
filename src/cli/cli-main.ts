import {
  findCommandSpec,
  isCommandGroup,
  normalizeCommandPositionals,
  parseArgs,
  resolveHelpPath,
  validateCommandAndFlags
} from './arguments/args'
import { specPaths } from './discovery/command-spec'
import { readOrcaCliVersion } from './cli-version'
import { dispatch } from './dispatch/dispatch'
import { reportCliError } from './output/cli-error'
import { cliErrorExitCode } from './output/cli-exit-code'
import { printHelp } from './discovery/help'
import type { RuntimeClient } from './runtime/client'
import { assertLocalCommand, LOCAL_COMMAND_SPECS as COMMAND_SPECS } from './specs/local-desktop'
import { resolveOrchestrationCliExecutable } from './orchestration/recovery/orchestration-recovery-command'
import { refuseConflictingSessionCallerFlags } from './orchestration/identity/session-caller-flags'
import { adoptSessionToolCaller, tradeSessionToolToken } from './runtime/session-tool-caller'
import {
  closeAdmittedEnvironmentStore,
  useInlineEnvironmentStoreForCli
} from '../shared/remote-runtime/host-store/runtime-environment-store-execution'

const COMMAND_PATHS = COMMAND_SPECS.flatMap((spec) => specPaths(spec))

// Defer the runtime graph until after help and validation; await it to keep ctx.client synchronous.
async function loadRuntimeClientClass(): Promise<typeof RuntimeClient> {
  return (await import('./runtime/client.js')).RuntimeClient
}

export async function runCliMain(
  argv: string[],
  cwd: string,
  configureExecutable?: (commandPath: readonly string[]) => void
): Promise<void> {
  // Why: version audits use the bundled launcher; Electron intercepts direct binary version flags.
  if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-v')) {
    const version = readOrcaCliVersion()
    if (!version) {
      process.stderr.write('Could not determine the Yueban IDE version for this build.\n')
      process.exitCode = 1
      return
    }
    process.stdout.write(`${version}\n`)
    return
  }
  const parsed = normalizeCommandPositionals(
    COMMAND_SPECS,
    parseArgs(argv, COMMAND_PATHS, COMMAND_SPECS)
  )
  const helpPath = resolveHelpPath(parsed)
  if (helpPath !== null) {
    printHelp(COMMAND_SPECS, helpPath)
    if (
      helpPath.length > 0 &&
      !findCommandSpec(COMMAND_SPECS, helpPath) &&
      !isCommandGroup(COMMAND_SPECS, helpPath)
    ) {
      process.exitCode = 1
    }
    return
  }
  if (parsed.commandPath.length === 0) {
    printHelp(COMMAND_SPECS, [])
    return
  }
  if (
    parsed.flags.size === 0 &&
    !findCommandSpec(COMMAND_SPECS, parsed.commandPath) &&
    isCommandGroup(COMMAND_SPECS, parsed.commandPath)
  ) {
    printHelp(COMMAND_SPECS, parsed.commandPath)
    return
  }
  const json = parsed.flags.has('json')

  try {
    // Report invalid commands before runtime lookup can mask them with connection errors.
    validateCommandAndFlags(COMMAND_SPECS, parsed)
    const agentFlag = parsed.commandPath[0] === 'automations' ? 'provider' : 'agent'
    const agent = parsed.flags.get(agentFlag)
    if (typeof agent === 'string' && parsed.commandPath[0] !== 'search') {
      const aliases = agent.split(',').map((id) => {
        const name = id.trim()
        if (name === 'agy') {
          return 'antigravity'
        }
        if (name === 'claude-code') {
          return 'claude'
        }
        return name
      })
      parsed.flags.set(agentFlag, aliases.join(','))
    }
    assertLocalCommand(parsed.commandPath, parsed.flags)
    configureExecutable?.(parsed.commandPath)
    const commandSpec = findCommandSpec(COMMAND_SPECS, parsed.commandPath)
    // A local client only: the token names a session on this host.
    await adoptSessionToolCaller(process.env, async (token) =>
      tradeSessionToolToken(
        new (await loadRuntimeClientClass())(undefined, undefined, null, null),
        token
      )
    )
    // Every client below uses the default profile; a foreign pane handle must not reach it.
    if (process.env.ORCA_TERMINAL_HANDLE) {
      const fence = await import('./runtime/connection/runtime-source-fence.js')
      fence.dropForeignTerminalHandle(process.env)
    }
    refuseConflictingSessionCallerFlags(commandSpec, parsed.flags)
    const RuntimeClientClass = await loadRuntimeClientClass()
    let client: RuntimeClient | undefined
    await dispatch(parsed.commandPath, {
      flags: parsed.flags,
      // Why: local-only handlers must not resolve runtime metadata just to dispatch.
      get client() {
        client ??= new RuntimeClientClass(
          undefined,
          undefined,
          null,
          null,
          resolveOrchestrationCliExecutable(),
          argv
        )
        return client
      },
      cwd,
      json,
      rawArgs: argv
    })
  } catch (error) {
    const worktreeSelector = parsed.flags.get('worktree')
    const repoSelector = parsed.flags.get('repo')
    const terminal = parsed.flags.get('terminal')
    reportCliError(error, json, {
      commandPath: parsed.commandPath,
      ...(typeof worktreeSelector === 'string' ? { worktreeSelector } : {}),
      ...(typeof repoSelector === 'string' ? { repoSelector } : {}),
      terminalSelector: typeof terminal === 'string' ? { value: terminal } : undefined
    })
    process.exitCode = cliErrorExitCode(error, parsed.commandPath)
  }
}

export function runCliExecutable(argv: string[], cwd: string): Promise<void> {
  return runCliMain(argv, cwd, () => useInlineEnvironmentStoreForCli()).finally(
    closeAdmittedEnvironmentStore
  )
}
