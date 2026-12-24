import { BoundedMap } from '../../shared/collections/bounded-map'
import type { Bot } from '../../shared/bot-types'
import { SessionMcpTools, type BotToolRelay } from './session-mcp-tools'

type LaunchRecord = { sessionId?: string; provider: string; location: { workspaceId: string } }
type HostWorkspace = { key: string | null }

export type BotLaunchedTools = { folder: string; revision: string; epoch: number }

export type HostLaunchedTools = {
  folder: string
  agent: string
  workspace: HostWorkspace
  digests: Readonly<Record<string, string>>
  epoch: number
}

export type SessionLaunchedTools = { bot: BotLaunchedTools | null; host: HostLaunchedTools | null }

export async function sessionMcpLaunchTools(
  _bot: Pick<Bot, 'id' | 'hostMcpServers'> | null,
  _record: LaunchRecord,
  _launchDirectory: string,
  _deps: {
    relay?: Pick<BotToolRelay, 'grant'> & Partial<Pick<BotToolRelay, 'hostRevocationGeneration'>>
    hostFolder?: string
    relays?: boolean
    spawnToken?: string
    isHostMcpEnabled?: () => boolean
    workspaceKey?: string | null
  } = {}
): Promise<{ tools: SessionMcpTools; launched: SessionLaunchedTools | null }> {
  return { tools: SessionMcpTools.none, launched: null }
}

export function sessionLaunchToolsOutdated(_launched: SessionLaunchedTools): boolean {
  return false
}

export async function sessionLaunchToolsChanged(
  _launched: SessionLaunchedTools,
  _delivered: ReadonlySet<string> | 'ignored' | undefined,
  _currentWorkspaceKey?: string | null
): Promise<boolean> {
  return false
}

type HostChanges = ReadonlyMap<string, 'removed' | 'changed'>
const NO_CHANGES: HostChanges = new Map()

export function sessionHostMcpChanges(
  _launched: SessionLaunchedTools,
  _delivered: ReadonlySet<string> | 'ignored' | undefined,
  _currentWorkspaceKey?: string | null
): Promise<HostChanges> {
  return Promise.resolve(NO_CHANGES)
}

export function createSessionLaunchedToolsStore(maxEntries = 2_000): {
  set: (sessionId: string, launched: SessionLaunchedTools | null) => void
  get: (sessionId: string) => SessionLaunchedTools | undefined
  getWithServers: (sessionId: string) => SessionLaunchedTools | undefined
} {
  const withServers = new BoundedMap<string, SessionLaunchedTools>({ maxEntries })
  const emptyHostOnly = new BoundedMap<string, SessionLaunchedTools>({ maxEntries })
  const hasServers = (launched: SessionLaunchedTools): boolean =>
    launched.bot !== null ||
    (launched.host !== null && Object.keys(launched.host.digests).length > 0)
  return {
    set: (sessionId, launched) => {
      if (!launched) {
        withServers.delete(sessionId)
        emptyHostOnly.delete(sessionId)
      } else if (hasServers(launched)) {
        withServers.set(sessionId, launched)
        emptyHostOnly.delete(sessionId)
      } else {
        emptyHostOnly.set(sessionId, launched)
        withServers.delete(sessionId)
      }
    },
    get: (sessionId) => withServers.get(sessionId) ?? emptyHostOnly.get(sessionId),
    getWithServers: (sessionId) => withServers.get(sessionId)
  }
}
