import { MCP_SERVER_METHODS } from './mcp-servers'
import { MCP_SERVER_SIGN_IN_METHODS } from './mcp-servers-sign-in'
import { MCP_SERVER_PASTE_METHODS } from './mcp-servers-paste'

export const BOT_RPC_METHODS = [
  ...MCP_SERVER_METHODS,
  ...MCP_SERVER_SIGN_IN_METHODS,
  ...MCP_SERVER_PASTE_METHODS
] as const
