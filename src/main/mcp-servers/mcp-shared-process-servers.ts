import type { BotToolServer } from '../../shared/bot-tools'

export type McpCommandServer = Extract<BotToolServer, { command: string }> & { id: string }

export async function sharedMcpProcessServers(
  _folder?: string
): Promise<ReadonlyMap<string, McpCommandServer>> {
  return new Map()
}
