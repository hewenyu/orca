import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import { createUnopenedRootRecovery } from './structured-agent-session-unopened-root-recovery'

export function startRootRecovery(
  context: StructuredAgentSessionMutationContext,
  reconcileRestartLeases: () => Promise<void>
) {
  const { journalDatabase: db } = context.deps
  const hasUnreconciled = () => context.deps.store.hasUnreconciledLease()
  const unopenedRoots = createUnopenedRootRecovery({
    openDeps: context.deps,
    store: context.deps.store,
    sessions: context.sessions,
    serialize: context.serialize,
    reconcileLeases: async () => {
      await reconcileRestartLeases()
      return !hasUnreconciled()
    },
    now: context.now,
    hasUnreconciled,
    onRecordsChanged: context.deps.store.onRecordsChanged,
    logger: context.deps.logger
  })
  const unsubscribe = db.onSessionCommit(unopenedRoots.committed)
  unopenedRoots.schedule()
  return {
    opened: unopenedRoots.clear,
    evicted: unopenedRoots.mark,
    dispose: () => {
      unsubscribe()
      unopenedRoots.dispose()
    }
  }
}
