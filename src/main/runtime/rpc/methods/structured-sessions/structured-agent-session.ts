import {
  SHARE_BY_ENVELOPE_SESSION,
  SHARE_BY_SESSION
} from '../../../../../shared/bots/bot-share-rpc-methods'
import { STRUCTURED_AGENT_SESSION_CANCEL_METHOD } from '../structured-agent-session-cancel-method'
import { STRUCTURED_AGENT_SESSION_MCP_METHODS } from './catalog/structured-agent-session-mcp'
import { STRUCTURED_AGENT_SESSION_MCP_APP_METHODS } from './catalog/structured-agent-session-mcp-app'
import { STRUCTURED_AGENT_SESSION_AUTO_REVIEW_METHODS } from './conversation/structured-agent-session-auto-review-approval'
import { STRUCTURED_AGENT_SESSION_ACCOUNT_USAGE_METHODS } from './catalog/structured-agent-session-account-usage'
import { STRUCTURED_AGENT_SESSION_SIGN_IN_ENV_METHODS } from './catalog/structured-agent-session-sign-in-env'
import { STRUCTURED_AGENT_SESSION_USAGE_LIMIT_CONTINUE_METHODS } from './catalog/structured-agent-session-usage-limit-continue'
import { STRUCTURED_AGENT_SESSION_SKIP_ASYNC_QUESTIONS_METHODS } from './conversation/structured-agent-session-skip-async-questions'
import { STRUCTURED_AGENT_SESSION_CLOSE_METHOD } from './conversation/structured-agent-session-close-method'
import { STRUCTURED_AGENT_SESSION_DELETE_METHOD } from './conversation/structured-agent-session-delete-method'
import { STRUCTURED_AGENT_SESSION_SUBSCRIBE_METHOD } from './subscriptions/structured-agent-session-subscribe-method'
import { STRUCTURED_AGENT_SESSION_LIVE_TEXT_SHOWN_METHOD } from './subscriptions/structured-agent-session-live-text-shown-method'
import {
  clientReadsCurrentRequests,
  STRUCTURED_AGENT_SESSION_CURRENT_REQUESTS_METHODS
} from './conversation/structured-agent-session-current-requests'
import { clientSupportsSnapshotCatchUp } from './history/structured-agent-session-history-capability'
import { projectBackgroundTaskHistory } from './history/structured-agent-session-background-task-capability'
import { projectTurnItemHistory } from './history/structured-agent-session-turn-item-capability'
import { defineMethod, notShared, type RpcContext } from '../../core'
import { callerListIn } from '../../../session-tabs/person/person-workspace-target'
import { defineLayoutWriteMethod } from '../../layout-write-method'
import * as gate from './creation/structured-agent-session-gate'
import * as createHandler from './creation/structured-agent-session-create-handler'
import { STRUCTURED_AGENT_SESSION_HOLD_METHODS } from './conversation/structured-agent-session-hold'
import { STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS } from './conversation/structured-agent-session-prompt-response'
import { STRUCTURED_AGENT_SESSION_REVEAL_METHODS } from './conversation/structured-agent-session-reveal'
import { STRUCTURED_AGENT_SESSION_REGENERATE_NAME_METHODS } from './conversation/structured-agent-session-regenerate-name'
import { STRUCTURED_AGENT_SESSION_RENAME_METHODS } from './conversation/structured-agent-session-rename'
import { STRUCTURED_AGENT_SESSION_QUEUED_METHODS } from './conversation/structured-agent-session-queued-methods'
import { STRUCTURED_AGENT_SESSION_RESTART_RESUME_METHODS } from './conversation/structured-agent-session-restart-resume'
import { STRUCTURED_AGENT_SESSION_STATUS_METHODS } from './subscriptions/structured-agent-session-status-stream'
import { structuredAgentSessionSubscriptionBase as subscriptionBaseFor } from './subscriptions/structured-agent-session-subscription-id'
import { STRUCTURED_AGENT_SESSION_TURN_COMPLETION_METHODS } from './subscriptions/structured-agent-session-turn-completion-stream'
import { STRUCTURED_AGENT_SESSION_THREAD_GOAL_METHODS } from './conversation/structured-agent-session-thread-goal'
import { STRUCTURED_AGENT_SESSION_CONVERSATION_OUTLINE_METHODS } from './history/structured-agent-session-conversation-outline'
import { STRUCTURED_AGENT_SESSION_ITEM_METHODS } from './history/structured-agent-session-item'
import { STRUCTURED_AGENT_SESSION_BACKGROUND_COMMAND_METHODS } from './history/structured-agent-session-background-command'
import { STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS } from './identity/structured-agent-session-tool-caller'
import { STRUCTURED_AGENT_SESSION_SEND_RECORDED_METHODS } from './history/structured-agent-session-send-recorded'
import { STRUCTURED_AGENT_SESSION_OPTIONS_READ_METHODS } from './catalog/structured-agent-session-options-read'
import * as sp from '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'
import { sendStructuredAgentSessionForClient } from './conversation/structured-agent-session-send-compatibility'
import { runConversationCommandForClient } from './conversation/structured-agent-session-conversation-command'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { refusingStructuredAgentSessionCreatesClosedFirst } from './creation/structured-agent-session-close-before-create'
import * as queuedImages from './attachments/structured-agent-session-queued-image-capability'
import { projectReceiptDeviceHistory } from './subscriptions/structured-agent-session-receipt-devices'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import { resolveLayer2WorkerCallerDispatch } from '../orchestration/two-layer-caller-guard'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../shared/orchestration/topology/two-layer-topology-policy'
import * as depthPolicy from '../../../../../shared/orchestration/workers/nested-worker-depth'

function assertNotLayer2WorkerStructuredCreate(ctx: RpcContext): void {
  if (PERSONAL_PHASE1_SURFACES.nestedLayer3Orchestration) {
    return
  }
  const workerDispatch = resolveLayer2WorkerCallerDispatch(ctx)
  if (workerDispatch) {
    throw new OrchestrationError(
      depthPolicy.NESTED_WORKER_DEPTH_EXCEEDED_CODE,
      depthPolicy.nestedWorkerDepthExceededMessage(
        workerDispatch.depth + 1,
        depthPolicy.STRICT_TWO_LAYER_MAX_DEPTH
      ),
      { effectsApplied: false, nextSteps: [...depthPolicy.NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS] }
    )
  }
}

function assertNotLayer2WorkerStructuredSend(sessionId: string, ctx: RpcContext): void {
  if (PERSONAL_PHASE1_SURFACES.workerToWorkerChat) {
    return
  }
  const workerDispatch = resolveLayer2WorkerCallerDispatch(ctx)
  if (workerDispatch && workerDispatch.assignee_orca_session_id !== sessionId.trim()) {
    throw new OrchestrationError(
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      `Orca Personal forbids Layer 2 workers from messaging another agent session (${sessionId}). Report directly to your Layer 1 Dictator (run:${workerDispatch.run_id}).`,
      { effectsApplied: false }
    )
  }
}

export const STRUCTURED_AGENT_SESSION_METHODS = [
  defineMethod({
    name: 'agentSession.rewind',
    ...notShared('workspace'),
    params: sp.RewindParams,
    handler: async (params, ctx) => {
      gate.requireStructuredCapability(ctx)
      await gate.ensureStructuredHostInstalled(ctx)
      return gate
        .requireStructuredSessionHost(ctx, params.envelope.sessionId)
        .rewind(gate.structuredCallerFor(ctx), params)
    }
  }),
  defineMethod({
    name: 'agentSession.rewindCheckpoint',
    ...notShared('workspace'),
    params: sp.RewindCheckpointParams,
    handler: async (params, ctx) => {
      gate.requireStructuredCapability(ctx)
      await gate.ensureStructuredHostInstalled(ctx)
      return gate
        .requireStructuredSessionHost(ctx, params.sessionId)
        .checkRewindCheckpoint(params.sessionId, params.itemId, ctx.signal)
    }
  }),
  defineMethod({
    name: 'agentSession.conversationCommand',
    ...notShared('workspace'),
    params: sp.ConversationCommandParams,
    handler: runConversationCommandForClient
  }),
  defineMethod({
    name: 'agentSession.createSupport',
    ...notShared('workspace'),
    params: sp.CreateSupportParams,
    handler: createHandler.handleStructuredAgentSessionCreateSupport
  }),
  defineLayoutWriteMethod({
    name: 'agentSession.create',
    requires: ['accounts'],
    ...notShared('workspace'),
    params: sp.CreateParams,
    handler: refusingStructuredAgentSessionCreatesClosedFirst((params, ctx, capture) => {
      assertNotLayer2WorkerStructuredCreate(ctx)
      return createHandler.handleStructuredAgentSessionCreate(params, ctx, capture)
    })
  }),
  defineMethod({
    name: 'agentSession.ensure',
    ...notShared('workspace'),
    params: sp.AttachParams,
    handler: async (params, ctx) => {
      assertNotLayer2WorkerStructuredCreate(ctx)
      return createHandler.attachClientSuppliedLocation(params, ctx)
    }
  }),
  defineMethod({
    name: 'agentSession.send',
    permission: 'workspace',
    share: SHARE_BY_ENVELOPE_SESSION,
    params: sp.SendParams,
    handler: async (params, ctx) => {
      assertNotLayer2WorkerStructuredSend(params.envelope.sessionId, ctx)
      return sendStructuredAgentSessionForClient(params, ctx)
    }
  }),
  STRUCTURED_AGENT_SESSION_CANCEL_METHOD,
  ...STRUCTURED_AGENT_SESSION_QUEUED_METHODS,
  STRUCTURED_AGENT_SESSION_CLOSE_METHOD,
  STRUCTURED_AGENT_SESSION_DELETE_METHOD,
  defineLayoutWriteMethod({
    name: 'agentSession.sleepWorkspace',
    ...notShared('workspace'),
    params: sp.SleepWorkspaceParams,
    handler: async (params, ctx) => {
      gate.requireStructuredCapability(ctx)
      // A teammate sleeps their own list's chats in their agent's Home; the owner sleeps them all.
      const list = callerListIn(ctx.runtime.bots.list(), params.workspaceId, ctx.callerScope)
      const member =
        list === 'host'
          ? undefined
          : (sessionId: string) => ctx.runtime.chatTabPerson(sessionId) === list
      const sleepInstalled = () =>
        getStructuredAgentSessionHost()?.sleepWorkspace(
          params.workspaceId,
          params.markAsleep,
          undefined,
          member
        )
      if (params.markAsleep) {
        return (await gate.requireInstalledStructuredHost(ctx)).sleepWorkspace(
          params.workspaceId,
          true,
          undefined,
          member
        )
      }
      const installedResult = sleepInstalled()
      if (installedResult) {
        return installedResult
      }
      try {
        const store = await ctx.runtime.openAgentSessionRecordStore()
        const appearedResult = sleepInstalled()
        if (appearedResult) {
          return appearedResult
        }
        const records = store
          .listConversations()
          .filter(
            (record) =>
              record.location.workspaceId === params.workspaceId &&
              record.location.executionHostId === LOCAL_EXECUTION_HOST_ID &&
              (member?.(record.sessionId) ?? true)
          )
        const stoppedSessionIds = records.filter((r) => r.neverStarted).map((r) => r.sessionId)
        const failures = records
          .filter((r) => !r.neverStarted)
          .map((r) => ({ sessionId: r.sessionId, reason: 'stop-unverifiable' as const }))
        return failures.length > 0 ? { stoppedSessionIds, failures } : { stoppedSessionIds }
      } catch (error) {
        const appearedResult = sleepInstalled()
        if (appearedResult) {
          return appearedResult
        }
        console.warn('[agent-session] workspace sleep record inventory failed', error)
        return { stoppedSessionIds: [], failures: [{ reason: 'inventory-unavailable' }] }
      }
    }
  }),
  ...STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS,
  defineMethod({
    name: 'agentSession.find',
    permission: 'workspace',
    share: SHARE_BY_SESSION,
    params: sp.FindParams,
    handler: async ({ sessionId, ...input }, ctx) => {
      const host = await gate.requireInstalledStructuredHost(ctx, sessionId)
      const { findInStructuredAgentSession } =
        await import('../../../../native-chat/transcript-find/structured-agent-session-find')
      return findInStructuredAgentSession(
        await host.journalReads(sessionId),
        sessionId,
        input,
        ctx.signal
      )
    }
  }),
  defineMethod({
    name: 'agentSession.history',
    permission: 'workspace',
    share: SHARE_BY_SESSION,
    params: sp.HistoryParams,
    handler: async (params, ctx) => {
      const host = await gate.requireInstalledStructuredHost(ctx, params.sessionId)
      const readsCurrentRequests = clientReadsCurrentRequests(ctx)
      const scope = ctx.clientKind === 'mobile' && readsCurrentRequests ? 'own-agent' : undefined
      let h = await host.history(
        params,
        scope,
        queuedImages.queuedImageHistoryReader(ctx),
        clientSupportsSnapshotCatchUp(ctx) && readsCurrentRequests
      )
      h = projectBackgroundTaskHistory(h, ctx)
      h = queuedImages.projectQueuedImageCardHistory(h, ctx)
      h = projectTurnItemHistory(h, ctx, host.sessionAgent(params.sessionId))
      return projectReceiptDeviceHistory(h, ctx)
    }
  }),
  STRUCTURED_AGENT_SESSION_SUBSCRIBE_METHOD,
  STRUCTURED_AGENT_SESSION_LIVE_TEXT_SHOWN_METHOD,
  defineMethod({
    name: 'agentSession.unsubscribe',
    permission: 'workspace',
    share: SHARE_BY_SESSION,
    params: sp.UnsubscribeParams,
    handler: async (params, ctx) => {
      gate.requireStructuredCleanupHost(ctx)
      const base = subscriptionBaseFor(ctx, params.sessionId)
      if (params.subscriptionId) {
        ctx.runtime.cleanupSubscription(`${base}:${params.subscriptionId}`)
      } else {
        ctx.runtime.cleanupSubscription(base)
        ctx.runtime.cleanupSubscriptionsByPrefix(`${base}:`)
      }
      return { unsubscribed: true }
    }
  }),
  ...STRUCTURED_AGENT_SESSION_HOLD_METHODS,
  ...STRUCTURED_AGENT_SESSION_REVEAL_METHODS,
  ...STRUCTURED_AGENT_SESSION_REGENERATE_NAME_METHODS,
  ...STRUCTURED_AGENT_SESSION_RENAME_METHODS,
  ...STRUCTURED_AGENT_SESSION_RESTART_RESUME_METHODS,
  ...STRUCTURED_AGENT_SESSION_USAGE_LIMIT_CONTINUE_METHODS,
  ...STRUCTURED_AGENT_SESSION_SKIP_ASYNC_QUESTIONS_METHODS,
  ...STRUCTURED_AGENT_SESSION_STATUS_METHODS,
  ...STRUCTURED_AGENT_SESSION_TURN_COMPLETION_METHODS,
  ...STRUCTURED_AGENT_SESSION_THREAD_GOAL_METHODS,
  ...STRUCTURED_AGENT_SESSION_CONVERSATION_OUTLINE_METHODS,
  ...STRUCTURED_AGENT_SESSION_ITEM_METHODS,
  ...STRUCTURED_AGENT_SESSION_BACKGROUND_COMMAND_METHODS,
  ...STRUCTURED_AGENT_SESSION_TOOL_CALLER_METHODS,
  ...STRUCTURED_AGENT_SESSION_SEND_RECORDED_METHODS,
  ...STRUCTURED_AGENT_SESSION_CURRENT_REQUESTS_METHODS,
  ...STRUCTURED_AGENT_SESSION_ACCOUNT_USAGE_METHODS,
  ...STRUCTURED_AGENT_SESSION_SIGN_IN_ENV_METHODS,
  ...STRUCTURED_AGENT_SESSION_MCP_METHODS,
  ...STRUCTURED_AGENT_SESSION_MCP_APP_METHODS,
  ...STRUCTURED_AGENT_SESSION_AUTO_REVIEW_METHODS,
  ...STRUCTURED_AGENT_SESSION_OPTIONS_READ_METHODS
]
