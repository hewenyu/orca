import { printHelp } from './discovery/help'
import { dispatch } from './dispatch/dispatch'
import { reportCliError } from './output/cli-error'
import { cliErrorExitCode } from './output/cli-exit-code'
import type { RuntimeClient } from './runtime/client'
import { RuntimeClientError } from './runtime/connection/types'
import { COMMAND_SPECS } from './specs'
import * as phase1 from '../shared/personal/phase1-surface-policy'

async function loadRuntimeClientClass(): Promise<typeof RuntimeClient> {
  return (await import('./runtime/client.js')).RuntimeClient
}

function reportStrippedAgentTeams(commandPath: string[], json: boolean): void {
  const error = new RuntimeClientError(
    phase1.PHASE1_STRIPPED_SURFACE_CODE,
    phase1.claudeAgentTeamsDisabledMessage()
  )
  reportCliError(error, json, { commandPath })
  process.exitCode = cliErrorExitCode(error, commandPath)
}

export async function maybeRunAgentTeamsCliShim(
  argv: string[],
  cwd: string,
  configureExecutable?: (commandPath: readonly string[]) => void
): Promise<boolean> {
  if (argv[0] === 'agent-teams-tmux') {
    if (!phase1.PERSONAL_PHASE1_SURFACES.claudeAgentTeams) {
      reportStrippedAgentTeams(['agent-teams-tmux'], argv.includes('--json'))
      return true
    }
    configureExecutable?.(['agent-teams-tmux'])
    await runAgentTeamsTmuxShim(argv.slice(1))
    return true
  }
  if (argv[0] === 'claude-teams') {
    if (!phase1.PERSONAL_PHASE1_SURFACES.claudeAgentTeams) {
      reportStrippedAgentTeams(['claude-teams'], argv.includes('--json'))
      return true
    }
    if (argv.length === 2 && (argv[1] === '--help' || argv[1] === '-h')) {
      printHelp(COMMAND_SPECS, ['claude-teams'])
      return true
    }
    await runClaudeTeams(argv.slice(1), cwd)
    return true
  }
  return false
}

async function runClaudeTeams(argv: string[], cwd: string): Promise<void> {
  try {
    const client = new (await loadRuntimeClientClass())(undefined, undefined, null, null)
    await dispatch(['claude-teams'], {
      flags: new Map(),
      client,
      cwd,
      json: false,
      rawArgs: argv
    })
  } catch (error) {
    reportCliError(error, false, { commandPath: ['claude-teams'] })
    process.exitCode = 1
  }
}

const AGENT_TEAMS_TMUX_SHIM_TIMEOUT_MS = 30_000

async function runAgentTeamsTmuxShim(argv: string[]): Promise<void> {
  try {
    const client = new (await loadRuntimeClientClass())(undefined, AGENT_TEAMS_TMUX_SHIM_TIMEOUT_MS)
    const response = await client.call<{
      tmux: { stdout: string; stderr: string; exitCode: number }
    }>(
      'agentTeams.tmuxCompat',
      {
        teamId: process.env.ORCA_AGENT_TEAMS_TEAM_ID,
        token: process.env.ORCA_AGENT_TEAMS_TOKEN,
        envPane: process.env.TMUX_PANE,
        cwd: process.cwd(),
        argv
      },
      { timeoutMs: AGENT_TEAMS_TMUX_SHIM_TIMEOUT_MS }
    )
    process.stdout.write(response.result.tmux.stdout)
    process.stderr.write(response.result.tmux.stderr)
    process.exitCode = response.result.tmux.exitCode
  } catch (error) {
    reportCliError(error, false, { commandPath: ['agent-teams-tmux'] })
    process.exitCode = 1
  }
}
