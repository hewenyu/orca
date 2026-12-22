import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionConversationOpenDeps } from '../host/structured-agent-session-conversation-open'

export type UnopenedRootRecoveryDeps = {
  openDeps: StructuredAgentSessionConversationOpenDeps
  store: Pick<
    StructuredAgentSessionHostDeps['store'],
    | 'getConversation'
    | 'isSessionTabVisible'
    | 'isSessionInBackground'
    | 'listVisibleSessionIds'
    | 'listBackgroundSessionIds'
  >
  now?: () => number
  onRecordsChanged?: StructuredAgentSessionHostDeps['store']['onRecordsChanged']
  hasUnreconciled?: () => boolean
  onExternalCommit?: (id: string) => void
  sessions: ReadonlyMap<string, unknown>
  serialize: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>
  reconcileLeases: () => Promise<boolean>
  onRecovered?: (sessionId: string) => void
  logger: StructuredAgentSessionHostDeps['logger']
}

export type UnopenedRootRecovery = {
  schedule: (ids?: readonly string[]) => void
  recoverNow: (ids?: readonly string[]) => Promise<void>
  tick: () => void
  mark: (sessionId: string) => void
  committed: (change: { sessionId: string; ownerToken?: string }) => void
  clear: (sessionId: string) => void
  dispose: () => void
}
