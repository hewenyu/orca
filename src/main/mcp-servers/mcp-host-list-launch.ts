import type { BotToolServer } from '../../shared/bot-tools'
import {
  ALL_MCP_SERVER_WORKSPACES,
  MCP_SERVER_AGENT_PATTERN,
  McpServerWorkspacesSchema,
  type McpServer,
  type McpServerWorkspaces
} from '../../shared/mcp-servers/mcp-servers'
import { mcpHostListFolder } from './mcp-host-list-folder'

export type McpLaunchServers = {
  servers: BotToolServer[]
  sharedProcesses: ReadonlyMap<string, string>
}

const NO_WORKSPACES: McpServerWorkspaces = { later: false, on: [], off: [] }

export type McpServerSettings = Pick<McpServer, 'agentsOff' | 'workspaces' | 'sharedProcess'>

export type HostMcpToolsSnapshot = {
  text: string | null
  file: Readonly<Record<string, unknown>>
  credentials: ReadonlyMap<string, unknown>
}

export type McpHostListRead = (folder: string) => Promise<HostMcpToolsSnapshot>

export type McpLaunchEntry = { id: string | null; server: BotToolServer }

type LaunchWorkspace = { key: string | null } | 'any'

export function mcpServerSettingsOf(extras: Record<string, unknown>): McpServerSettings {
  const agentsOff = Array.isArray(extras.agentsOff)
    ? extras.agentsOff.filter(
        (agent): agent is string =>
          typeof agent === 'string' && MCP_SERVER_AGENT_PATTERN.test(agent)
      )
    : []
  const workspaces =
    extras.workspaces === undefined
      ? ALL_MCP_SERVER_WORKSPACES
      : (McpServerWorkspacesSchema.safeParse(extras.workspaces).data ?? NO_WORKSPACES)
  return {
    agentsOff: [...new Set(agentsOff)],
    workspaces,
    sharedProcess: extras.sharedProcess === true
  }
}

export async function mcpHostListAtEpoch(
  _folder: string,
  _epoch: number
): Promise<HostMcpToolsSnapshot> {
  return { text: null, file: {}, credentials: new Map() }
}

export async function mcpServersForLaunch(
  _agent: string,
  _workspace: LaunchWorkspace,
  _folder = mcpHostListFolder()
): Promise<McpLaunchServers> {
  return { servers: [], sharedProcesses: new Map() }
}

export async function mcpServersWithDigestsForLaunch(
  _agent: string,
  _workspace: LaunchWorkspace,
  _folder = mcpHostListFolder(),
  _read?: McpHostListRead
): Promise<McpLaunchServers & { digests: Record<string, string>; configFileMissing: boolean }> {
  return {
    servers: [],
    sharedProcesses: new Map(),
    digests: {},
    configFileMissing: true
  }
}

export async function mcpServerForLaunch(
  _id: string,
  _agent: string,
  _workspace: LaunchWorkspace,
  _folder = mcpHostListFolder()
): Promise<BotToolServer | null> {
  return null
}

export async function mcpServerEntriesForLaunch(
  _agent: string,
  _workspace: LaunchWorkspace,
  _folder = mcpHostListFolder(),
  _read?: McpHostListRead
): Promise<{
  entries: McpLaunchEntry[]
  sharedProcesses: ReadonlyMap<string, string>
  digestOf: (server: BotToolServer) => string
}> {
  return {
    entries: [],
    sharedProcesses: new Map(),
    digestOf: () => ''
  }
}

export async function mcpServerProblemTargets(
  _agent: string,
  _only: ReadonlySet<string> | null,
  _folder = mcpHostListFolder()
): Promise<{ ids: Map<string, string>; names: Set<string> }> {
  return { ids: new Map(), names: new Set() }
}

export async function isHostMcpConfigDirAbsent(
  _hostFolder: string,
  _launchDirectory: string
): Promise<boolean> {
  return true
}
