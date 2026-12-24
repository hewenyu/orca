import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type {
  AgentSessionMcpOrcaServer,
  AgentSessionMcpResult,
  AgentSessionMcpServer,
  AgentSessionMcpServerStatus
} from '../../shared/agent-session/options/protocol/agent-session-mcp'
import {
  overlayEnvironmentVariables,
  readEnvironmentVariable
} from '../../shared/shell/launch/environment-overlay'
import { ompDefaultAgentDir, readOmpMcpServers } from '../omp/omp-mcp-servers'
import { agentAccountHomeEnv } from './agent-account-home-env'
import { agentOwnMcpConfig } from './agent-own-mcp-server-names'
import type { AgentMcpConfigName } from './agent-configs/agent-mcp-config-read'

export type KnownMcpLaunch = {
  sessionId: string
  agent: string
  workspaceId: string
  cwd: () => Promise<string | null>
  accountHome: AgentSessionAccountHome | null
  running: boolean
  manages: boolean
}

type RowStatus = 'not-started' | 'unreported'

export async function withKnownSessionMcpServers(
  answer: AgentSessionMcpResult,
  launch: KnownMcpLaunch
): Promise<AgentSessionMcpResult> {
  try {
    if (answer.status === 'ok') {
      return answer
    }
    const listsNothing = answer.status === 'unsupported' && !launch.manages
    if (answer.status !== 'not-running' && !listsNothing) {
      return answer
    }
    const resting = answer.status === 'not-running' || !launch.running
    const servers = await knownRows(launch, resting ? 'not-started' : 'unreported')
    return { status: resting ? 'not-running' : 'ok', servers }
  } catch (error) {
    console.warn('[mcp-servers] the chat’s servers could not be read', error)
  }
  return answer
}

async function readOmpOwnMcpNames(env: NodeJS.ProcessEnv, cwd: string | null): Promise<string[]> {
  const defined: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) {
      defined[key] = value
    }
  }
  const agentDir =
    readEnvironmentVariable(defined, 'PI_CODING_AGENT_DIR') ||
    ompDefaultAgentDir(homedir(), defined)
  const projectDir = cwd ?? join(agentDir, '__orca_no_project__')
  const servers = await readOmpMcpServers({
    cwd: projectDir,
    env: overlayEnvironmentVariables(defined, { PI_CODING_AGENT_DIR: agentDir }, process.platform),
    version: '18.12.6'
  })
  return servers.map((server) => server.name)
}

async function knownRows(
  launch: KnownMcpLaunch,
  status: RowStatus
): Promise<AgentSessionMcpServer[]> {
  const env = agentAccountHomeEnv(launch.agent, launch.accountHome)
  const cwd = await launch.cwd()
  const config = await agentOwnMcpConfig(launch.agent, env, cwd)
  const ompNames = launch.agent === 'omp' ? await readOmpOwnMcpNames(env, cwd) : []
  const own = new Map<string, AgentSessionMcpServer>()
  for (const entry of config.entries) {
    if (!config.orcaOwned.has(entry.name)) {
      const disabled = entry.disabled || config.folderDisabled.has(entry.name)
      own.set(
        `${entry.scope}\0${entry.projectPath ?? ''}\0${entry.name}`,
        ownRow(launch.agent, entry, disabled ? 'disabled' : status)
      )
    }
  }
  for (const name of ompNames) {
    own.set(`omp\0${name}`, row(name, null, status))
  }
  return [...own.values()]
}

export async function readRunningOrcaMcpMeta(
  _sessionId: string,
  _agent: string,
  _workspaceKey: string | null,
  _result: AgentSessionMcpResult
): Promise<ReadonlyMap<string, AgentSessionMcpOrcaServer> | undefined> {
  return undefined
}

function ownRow(
  agent: string,
  { name, scope, projectPath }: AgentMcpConfigName,
  status: AgentSessionMcpServerStatus
): AgentSessionMcpServer {
  const source =
    scope === 'project' ? 'project' : agent === 'claude' && projectPath ? 'local' : 'user'
  return row(name, source, status)
}

const row = (
  name: string,
  source: string | null,
  status: AgentSessionMcpServerStatus
): AgentSessionMcpServer => ({
  name,
  status,
  source,
  toolCount: null,
  error: null,
  canSignIn: false,
  canReconnect: false,
  canToggle: false
})
