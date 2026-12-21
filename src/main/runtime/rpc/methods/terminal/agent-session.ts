import { ensureAgentSessionFeatureRequirement } from '../../startup/agent-launch-feature-requirement'
import { terminalImageViewerSupported } from '../../../terminal/launch/terminal-image-viewer-env'
import {
  type RuntimeAgentSessionRpcCaller,
  AGENT_SESSION_OPERATION_FUTURE_SKEW_MS,
  parseAgentSessionOperationTimestamp
} from '../../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import type { RpcContext } from '../../core'
import { defineLayoutWriteMethod } from '../../layout-write-method'
import {
  CreateAgentSessionParams,
  EnsureAgentSessionParams
} from '../../../../../shared/rpc-contract/terminal/agent-session-params'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import { resolveLayer2WorkerCallerDispatch } from '../orchestration/two-layer-caller-guard'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import {
  NESTED_WORKER_DEPTH_EXCEEDED_CODE,
  NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS,
  STRICT_TWO_LAYER_MAX_DEPTH,
  nestedWorkerDepthExceededMessage
} from '../../../../../shared/orchestration/workers/nested-worker-depth'

function assertNotLayer2WorkerAgentSessionCaller(context: RpcContext): void {
  if (PERSONAL_PHASE1_SURFACES.nestedLayer3Orchestration) {
    return
  }
  const workerDispatch = resolveLayer2WorkerCallerDispatch(context)
  if (workerDispatch) {
    throw new OrchestrationError(
      NESTED_WORKER_DEPTH_EXCEEDED_CODE,
      nestedWorkerDepthExceededMessage(workerDispatch.depth + 1, STRICT_TWO_LAYER_MAX_DEPTH),
      { effectsApplied: false, nextSteps: [...NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS] }
    )
  }
}

async function callerContext(
  context: RpcContext,
  worktree: string | undefined
): Promise<RuntimeAgentSessionRpcCaller> {
  const { pairedDeviceId, clientId, clientKind, signal } = context
  const viewerSupported = terminalImageViewerSupported(context)
  const holder = await context.runtime.tabListHolderOf(worktree, context.callerScope)
  return {
    ...(holder ? { holder } : {}),
    ...((pairedDeviceId ?? clientId) !== undefined ? { clientId: pairedDeviceId ?? clientId } : {}),
    ...(clientKind !== undefined ? { clientKind } : {}),
    ...(signal ? { signal } : {}),
    ...(viewerSupported !== undefined ? { terminalImageViewerSupported: viewerSupported } : {})
  }
}

function withExecutionHostAgentPresentation<T extends { presentation?: 'background' | 'focused' }>(
  params: T,
  clientKind: 'mobile' | 'runtime' | undefined
): T {
  // Paired viewers focus their own mirror; the execution host may have no renderer.
  return clientKind && params.presentation === 'focused'
    ? { ...params, presentation: 'background' }
    : params
}

function assertOperationTimestampWithinFutureSkew(clientOperationId: string): void {
  const timestamp = parseAgentSessionOperationTimestamp(clientOperationId)
  if (timestamp === null || timestamp > Date.now() + AGENT_SESSION_OPERATION_FUTURE_SKEW_MS) {
    // The replay fence lives until the id's timestamp passes; bound how long a wrong clock holds it.
    throw new Error('agent_session_operation_invalid')
  }
}

export const AGENT_SESSION_METHODS = [
  defineLayoutWriteMethod({
    name: 'terminal.ensureAgentSession',
    requires: ensureAgentSessionFeatureRequirement,
    permission: 'workspace',
    share: 'not-shared',
    params: EnsureAgentSessionParams,
    handler: async (params, context) => {
      assertNotLayer2WorkerAgentSessionCaller(context)
      return context.runtime.ensureAgentSession(
        withExecutionHostAgentPresentation(params, context.clientKind),
        await callerContext(context, 'worktree' in params ? params.worktree : undefined)
      )
    }
  }),
  defineLayoutWriteMethod({
    name: 'terminal.createAgentSession',
    requires: ['accounts'],
    permission: 'workspace',
    share: 'not-shared',
    params: CreateAgentSessionParams,
    handler: async (params, context) => {
      assertNotLayer2WorkerAgentSessionCaller(context)
      assertOperationTimestampWithinFutureSkew(params.clientOperationId)
      return context.runtime.createAgentSession(
        withExecutionHostAgentPresentation(params, context.clientKind),
        await callerContext(context, params.worktree)
      )
    }
  })
]
