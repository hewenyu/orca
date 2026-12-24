import type { McpServer } from '../../shared/mcp-servers/mcp-servers'
import { mcpHostListFolder } from './mcp-host-list-folder'
import { McpServersError } from './mcp-servers-error'

export type BotToolSignInChangeMeta = {
  displayOnly?: boolean
}

export const noSignIn = (): McpServersError =>
  new McpServersError('mcp_server_no_sign_in', 'Orca doesn’t sign in to this server.')

export async function mcpServerSignInKey(
  _id: string,
  _folder = mcpHostListFolder(),
  _starting?: { signal?: AbortSignal }
): Promise<{ folder: string; credentialId: string } | null> {
  return null
}

export async function signOutMcpServer(
  _id: string,
  _folder = mcpHostListFolder()
): Promise<McpServer> {
  throw noSignIn()
}

export function onMcpHostListSignInChanged(
  _changed: (meta?: BotToolSignInChangeMeta) => void
): () => void {
  return () => {}
}
