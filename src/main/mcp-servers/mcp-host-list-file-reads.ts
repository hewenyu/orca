import { join } from 'node:path'
import type { BotToolServer } from '../../shared/bot-tools'
import {
  mcpAgentFilesFrom,
  type McpAgentFiles,
  type McpServer
} from '../../shared/mcp-servers/mcp-servers'
import { mcpHostListFolder } from './mcp-host-list-folder'

export function mcpHostListToolsPath(folder: string): string {
  return join(folder, '.orca', 'tools.json')
}

export async function readHostListFile(_folder: string): Promise<string | null> {
  return null
}

export async function readMcpAgentFiles(_folder = mcpHostListFolder()): Promise<McpAgentFiles> {
  return mcpAgentFilesFrom(() => false)
}

export async function findOwnMcpServer(
  _predicate: (server: BotToolServer) => boolean,
  _folder = mcpHostListFolder()
): Promise<McpServer | null> {
  return null
}
