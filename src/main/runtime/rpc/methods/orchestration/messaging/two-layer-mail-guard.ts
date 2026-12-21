import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import type { DispatchContextRow } from '../../../../orchestration/db/orchestration-records'
import { isSelfCreatedDispatch } from '../../../../orchestration/db/dispatch-creator-evaluation'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { dispatchReportMailbox } from '../../../../orchestration/workers/reports/dispatch-report-mailbox'
import {
  evaluateTwoLayerReplyPolicy,
  evaluateTwoLayerSendPolicy
} from '../../../../../../shared/orchestration/topology/two-layer-topology-policy'

function owningCoordinatorAddressesForDispatch(
  db: OrchestrationDb,
  dispatch: DispatchContextRow
): string[] {
  const owningRun = db.getRun(dispatch.run_id)
  return [
    dispatchReportMailbox(db, dispatch),
    owningRun?.coordinator_handle,
    owningRun?.coordinator_pane_key,
    owningRun?.coordinator_orca_session_id
      ? `orca-session:${owningRun.coordinator_orca_session_id}`
      : null,
    owningRun?.coordinator_orca_session_id
  ].filter((value): value is string => Boolean(value))
}

export function resolveAndEnforceTwoLayerSendPolicy(
  db: OrchestrationDb,
  args: {
    routingDispatchId?: string
    senderAddress: string
    senderPaneKey?: string
    to: string
  }
): DispatchContextRow | undefined {
  const activeSenderDispatch =
    (args.routingDispatchId ? db.getDispatchContextById(args.routingDispatchId) : undefined) ??
    db.getActiveDispatchForIdentity(args.senderAddress, args.senderPaneKey)
  if (!activeSenderDispatch || isSelfCreatedDispatch(activeSenderDispatch)) {
    return activeSenderDispatch
  }
  const decision = evaluateTwoLayerSendPolicy({
    senderWorker: {
      dispatchId: activeSenderDispatch.id,
      runId: activeSenderDispatch.run_id,
      depth: activeSenderDispatch.depth,
      owningCoordinatorAddresses: owningCoordinatorAddressesForDispatch(db, activeSenderDispatch)
    },
    to: args.to
  })
  if (!decision.allowed) {
    throw new OrchestrationError(decision.code, decision.message, { effectsApplied: false })
  }
  return activeSenderDispatch
}

export function enforceTwoLayerPlainMailReplyPolicy(
  db: OrchestrationDb,
  args: {
    senderAddress: string
    senderPaneKey?: string
    originalRunId: string
    originalFromHandle: string
  }
): void {
  const activeDispatch = db.getActiveDispatchForIdentity(args.senderAddress, args.senderPaneKey)
  if (!activeDispatch || isSelfCreatedDispatch(activeDispatch)) {
    return
  }
  const decision = evaluateTwoLayerReplyPolicy({
    senderWorker: {
      dispatchId: activeDispatch.id,
      runId: activeDispatch.run_id,
      depth: activeDispatch.depth,
      owningCoordinatorAddresses: owningCoordinatorAddressesForDispatch(db, activeDispatch)
    },
    originalRunId: args.originalRunId,
    originalFromAgent: args.originalFromHandle
  })
  if (!decision.allowed) {
    throw new OrchestrationError(decision.code, decision.message, { effectsApplied: false })
  }
}
