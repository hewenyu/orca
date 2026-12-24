import type { BotToolServer } from '../../shared/bot-tools'
import type { McpServer, McpServerWorkspaces } from '../../shared/mcp-servers/mcp-servers'
import { mcpHostListFolder } from './mcp-host-list-folder'
import { McpServersError } from './mcp-servers-error'

export async function addMcpServers(
  _given: readonly BotToolServer[],
  _options: {
    nameGiven: boolean
    signal?: AbortSignal
    workspaces?: McpServerWorkspaces
    agentsOff?: readonly string[]
  },
  _folder = mcpHostListFolder()
): Promise<McpServer[]> {
  throw new McpServersError(
    'mcp_server_gone',
    'Host MCP server management is unavailable in Sunshine.'
  )
}
