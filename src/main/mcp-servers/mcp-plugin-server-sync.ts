import type { BotToolServer } from '../../shared/bot-tools'

export type PluginMcpServer = { pluginKey: string; pluginName: string; server: BotToolServer }
export type PluginMcpServers = {
  declared: readonly PluginMcpServer[]
  held: ReadonlySet<string>
}
export type PluginMcpServerSyncResult = { wrote: boolean; settled: boolean }

export async function pluginMcpServersVersion(
  _plugins: PluginMcpServers,
  _folder?: string
): Promise<string> {
  return 'disabled'
}

export async function syncPluginMcpServers(
  _plugins: PluginMcpServers,
  _options?: { signal?: AbortSignal },
  _folder?: string
): Promise<PluginMcpServerSyncResult> {
  return { wrote: false, settled: true }
}
