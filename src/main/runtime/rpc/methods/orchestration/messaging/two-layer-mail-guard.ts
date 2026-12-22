import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import type { DispatchContextRow } from '../../../../orchestration/db/orchestration-records'
import { isSelfCreatedDispatch } from '../../../../orchestration/db/dispatch-creator-evaluation'
import { sendRemoteMessage } from '../../../../orchestration/legacy-remote/send-remote'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { dispatchReportMailbox } from '../../../../orchestration/workers/reports/dispatch-report-mailbox'
import { formatOrcaSessionAddress } from '../../../../../../shared/agent-session/identity/orca-session-address'
import { STRICT_TWO_LAYER_MAX_DEPTH } from '../../../../../../shared/orchestration/workers/nested-worker-depth'
import {
  evaluateTwoLayerReplyPolicy,
  evaluateTwoLayerSendPolicy
} from '../../../../../../shared/orchestration/topology/two-layer-topology-policy'
import { personalOrchestrationService } from '../../../../../personal/personal-orchestration-service'
import {
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  remoteDispatchDisabledMessage
} from '../../../../../../shared/personal/phase1-surface-policy'

export function maybeSendRemoteAttachment(
  db: OrchestrationDb,
  senderPaneKey: string | undefined,
  sendArgs: Omit<
    Parameters<typeof sendRemoteMessage>[0],
    'db' | 'senderPaneKey' | 'remoteAttachment' | 'processIncarnation'
  > & {
    processIncarnation: () => string | undefined
  }
): Promise<unknown> | undefined {
  const remoteAttachment = senderPaneKey && db.findActiveRemoteAttachmentForPane(senderPaneKey)
  if (!remoteAttachment || !senderPaneKey) {
    return undefined
  }
  if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
    throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, remoteDispatchDisabledMessage(), {
      effectsApplied: false
    })
  }
  return sendRemoteMessage({
    ...sendArgs,
    db,
    senderPaneKey,
    remoteAttachment,
    processIncarnation: sendArgs.processIncarnation()
  })
}

export function notifyTwoLayerWorkerBatonReturned(
  messageType: string | undefined,
  activeSenderDispatch: DispatchContextRow | undefined
): void {
  if (messageType === 'worker_done' && activeSenderDispatch) {
    personalOrchestrationService.notifyWorkerBatonReturned(activeSenderDispatch.id)
  }
}

export function guardPhase1RemoteSendParams<P extends { on?: string; onClient?: string }, C, R>(
  handler: (params: P, ctx: C) => Promise<R>
): (params: P, ctx: C) => Promise<R> {
  return async (params, ctx) => {
    if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
      const remoteTarget = params.on?.trim() || params.onClient?.trim()
      if (remoteTarget) {
        throw new OrchestrationError(
          PHASE1_STRIPPED_SURFACE_CODE,
          remoteDispatchDisabledMessage(remoteTarget),
          { effectsApplied: false }
        )
      }
    }
    return await handler(params, ctx)
  }
}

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
      ? formatOrcaSessionAddress(owningRun.coordinator_orca_session_id)
      : null,
    owningRun?.coordinator_orca_session_id
  ].filter((value): value is string => Boolean(value))
}

export function resolveAndEnforceTwoLayerSendPolicy(
  db: OrchestrationDb,
  args: {
    senderAddress: string
    senderPaneKey?: string | null
    senderOrcaSessionId?: string | null
    senderProcessIncarnation?: string | null
    to: string
  }
): DispatchContextRow | undefined {
  const senderDispatch = db.findDelegatedWorkerDispatchForIdentity({
    handle: args.senderAddress,
    paneKey: args.senderPaneKey,
    orcaSessionId: args.senderOrcaSessionId,
    processIncarnation: args.senderProcessIncarnation
  })
  if (!senderDispatch) {
    return undefined
  }
  const decision = evaluateTwoLayerSendPolicy({
    senderWorker: {
      dispatchId: senderDispatch.id,
      runId: senderDispatch.run_id,
      depth: senderDispatch.depth,
      owningCoordinatorAddresses: owningCoordinatorAddressesForDispatch(db, senderDispatch)
    },
    to: args.to
  })
  if (!decision.allowed) {
    throw new OrchestrationError(decision.code, decision.message, { effectsApplied: false })
  }
  return senderDispatch
}

export function createTwoLayerSendPolicyGuard(
  db: OrchestrationDb,
  sender: {
    address: string
    paneKey?: string | null
    orcaSessionId?: string | null
  },
  processIncarnation: () => string | undefined
): (to: string | undefined) => DispatchContextRow | undefined {
  let checkedTo: string | undefined
  let activeSenderDispatch: DispatchContextRow | undefined
  return (to) => {
    if (!to || to === checkedTo) {
      return activeSenderDispatch
    }
    checkedTo = to
    activeSenderDispatch = resolveAndEnforceTwoLayerSendPolicy(db, {
      senderAddress: sender.address,
      senderPaneKey: sender.paneKey,
      senderOrcaSessionId: sender.orcaSessionId,
      senderProcessIncarnation: processIncarnation(),
      to
    })
    return activeSenderDispatch
  }
}

export function enforceTwoLayerPlainMailReplyPolicy(
  db: OrchestrationDb,
  args: {
    senderAddress?: string | null
    senderPaneKey?: string | null
    senderOrcaSessionId?: string | null
    senderProcessIncarnation?: string | null
    fallbackDispatch?: DispatchContextRow
    originalRunId: string
    originalFromHandle: string
  }
): void {
  const senderDispatch =
    db.findDelegatedWorkerDispatchForIdentity({
      handle: args.senderAddress,
      paneKey: args.senderPaneKey,
      orcaSessionId: args.senderOrcaSessionId,
      processIncarnation: args.senderProcessIncarnation
    }) ??
    (args.fallbackDispatch &&
    !isSelfCreatedDispatch(args.fallbackDispatch) &&
    args.fallbackDispatch.depth >= STRICT_TWO_LAYER_MAX_DEPTH
      ? args.fallbackDispatch
      : undefined)
  if (!senderDispatch) {
    return
  }
  const decision = evaluateTwoLayerReplyPolicy({
    senderWorker: {
      dispatchId: senderDispatch.id,
      runId: senderDispatch.run_id,
      depth: senderDispatch.depth,
      owningCoordinatorAddresses: owningCoordinatorAddressesForDispatch(db, senderDispatch)
    },
    originalRunId: args.originalRunId,
    originalFromAgent: args.originalFromHandle
  })
  if (!decision.allowed) {
    throw new OrchestrationError(decision.code, decision.message, { effectsApplied: false })
  }
}
