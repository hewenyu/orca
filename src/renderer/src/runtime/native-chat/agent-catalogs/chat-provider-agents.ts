import { useAppViewExternalStore } from '@/store/retained-views/app-state-view'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { isLocalAgent } from '../../../../../shared/agent-launch/catalog/local-agents'
import {
  hostStructuredAgentsVersion,
  readHostStructuredAgents,
  subscribeHostStructuredAgents,
  type HostStructuredAgentsStatuses
} from '@/runtime/native-chat/agent-catalogs/host-structured-agents'

const BUILT_IN_CHAT_AGENTS: readonly TuiAgent[] = ['claude', 'codex']

/** Keep archived host snapshots from advertising retired chat providers. */
export function chatProviderAgents(
  executionHostId: string,
  statuses: HostStructuredAgentsStatuses
): TuiAgent[] {
  const registered = readHostStructuredAgents(executionHostId, statuses) ?? []
  return [
    ...new Set([
      ...BUILT_IN_CHAT_AGENTS,
      ...registered.map((row) => row.agent).filter((agent) => isLocalAgent(agent))
    ])
  ]
}

/** The chat agents whose chat runs a program Orca downloads on that host, apart from their CLI. */
export function managedRuntimeChatAgents(
  executionHostId: string,
  statuses: HostStructuredAgentsStatuses
): Set<string> {
  return new Set(
    readHostStructuredAgents(executionHostId, statuses)
      ?.filter((row) => isLocalAgent(row.agent) && row.managedRuntime)
      .map((row) => row.agent)
  )
}

export function useHostStructuredAgentsVersion(): number {
  return useAppViewExternalStore(
    subscribeHostStructuredAgents,
    hostStructuredAgentsVersion,
    hostStructuredAgentsVersion
  )
}
