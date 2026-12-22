import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../shared/orchestration/topology/two-layer-topology-policy'
import type { DispatchContextRow } from '../../../orchestration/db/orchestration-records'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import type { RpcContext } from '../../core'

export function resolveLayer2WorkerCallerDispatch(ctx: RpcContext): DispatchContextRow | undefined {
  if (ctx.caller?.kind === 'desktop') {
    return undefined
  }
  const db = ctx.runtime.getExistingOrchestrationDb?.()
  if (!db?.hasAnyDispatchContexts?.()) {
    return undefined
  }
  const sessionCaller =
    ctx.orchestrationCaller && ctx.orchestrationCaller.kind !== 'peer'
      ? ctx.orchestrationCaller
      : undefined
  const evidence = ctx.orchestrationCompatibilityEvidence
  const attested =
    ctx.orchestrationCompatibilityCallerAuthority ??
    (evidence
      ? ctx.runtime.verifyOrchestrationCompatibilityCaller?.(evidence, {
          currentRuntimeLaunchSufficient: true
        })
      : null)
  const handle =
    sessionCaller?.terminalHandle ?? attested?.terminalHandle ?? evidence?.terminalHandle ?? null
  const paneKey =
    sessionCaller?.paneKey ??
    attested?.paneKey ??
    (handle ? ctx.runtime.getTerminalPaneKey?.(handle) : null) ??
    evidence?.paneKey ??
    null
  const orcaSessionId = sessionCaller?.orcaSessionId ?? evidence?.agentSessionId ?? null
  if (!handle && !paneKey && !orcaSessionId) {
    return undefined
  }
  const processIncarnation =
    attested?.processIncarnation ??
    (handle ? ctx.runtime.getOrchestrationDispatchAuthority?.(handle)?.processIncarnation : null) ??
    null
  return db.findDelegatedWorkerDispatchForIdentity({
    handle,
    paneKey,
    orcaSessionId,
    processIncarnation
  })
}

export function assertNotLayer2WorkerLifecycleControl(ctx: RpcContext, action: string): void {
  const workerDispatch = resolveLayer2WorkerCallerDispatch(ctx)
  if (workerDispatch) {
    throw new OrchestrationError(
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      `Orca Personal forbids Layer 2 workers from calling ${action}. Only the Layer 1 Dictator may control worker lifecycles (run:${workerDispatch.run_id}).`,
      { effectsApplied: false }
    )
  }
}
