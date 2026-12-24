import type { BotToolInput, BotToolServer } from '../../shared/bot-tools'
import {
  mcpAgentFilesFrom,
  type McpAgentFiles,
  type McpFileAgent,
  type McpServer,
  type McpServerWorkspaces
} from '../../shared/mcp-servers/mcp-servers'
import { mcpHostListFolder } from './mcp-host-list-folder'
import { McpServersError } from './mcp-servers-error'

export type HostEntry = {
  id: string
  server: BotToolServer
  extras: Record<string, unknown>
}

export const nameTaken = (name: string): McpServersError =>
  new McpServersError('mcp_server_name_taken', `This host already has a server named ${name}.`)

const unavailable = (): McpServersError =>
  new McpServersError('mcp_server_gone', 'Host MCP server management is unavailable in Sunshine.')

export function agentFilesOf(_file: Readonly<Record<string, unknown>>): McpAgentFiles {
  return mcpAgentFilesFrom(() => false)
}

export async function readHostEntries(
  _folder = mcpHostListFolder()
): Promise<{ entries: HostEntry[]; file: Readonly<Record<string, unknown>> }> {
  return { entries: [], file: {} }
}

export async function changeHostEntries(
  _folder: string,
  _change: (entries: HostEntry[]) => HostEntry[],
  _options?: unknown
): Promise<void> {}

export async function entryById(_folder: string, _id: string): Promise<HostEntry> {
  throw unavailable()
}

export async function storedViews(_folder: string, _ids: readonly string[]): Promise<McpServer[]> {
  return []
}

export async function storedView(_folder: string, _id: string): Promise<McpServer> {
  throw unavailable()
}

export async function listMcpServers(_folder = mcpHostListFolder()): Promise<McpServer[]> {
  return []
}

export async function readMcpHostList(
  _folder = mcpHostListFolder()
): Promise<{ servers: McpServer[]; agentFiles: McpAgentFiles }> {
  return { servers: [], agentFiles: mcpAgentFilesFrom(() => false) }
}

export async function setMcpAgentFileAllowed(
  _agent: McpFileAgent,
  _allowed: boolean,
  _folder = mcpHostListFolder()
): Promise<McpAgentFiles> {
  return mcpAgentFilesFrom(() => false)
}

export async function updateMcpServer(
  _id: string,
  _version: string,
  _input: BotToolInput,
  _options?: { signal?: AbortSignal },
  _folder = mcpHostListFolder()
): Promise<McpServer> {
  throw unavailable()
}

export async function removeMcpServer(_id: string, _folder = mcpHostListFolder()): Promise<void> {
  throw unavailable()
}

export async function setMcpServerAgentEnabled(
  _id: string,
  _agent: string,
  _enabled: boolean,
  _folder = mcpHostListFolder()
): Promise<McpServer> {
  throw unavailable()
}

export async function setMcpServerWorkspaces(
  _id: string,
  _workspaces: McpServerWorkspaces,
  _options?: { base?: McpServerWorkspaces; folder?: string }
): Promise<McpServer> {
  throw unavailable()
}

export async function setMcpServerSharedProcess(
  _id: string,
  _enabled: boolean,
  _folder = mcpHostListFolder()
): Promise<McpServer> {
  throw unavailable()
}

export async function mcpServerDetails(_id: string, _folder = mcpHostListFolder()): Promise<never> {
  throw unavailable()
}
