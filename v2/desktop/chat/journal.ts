import { cleanup, signal } from 'nsh'
import { isEvent, isHistory, isPiece } from './wire'
import { startStructuredAgentSessionLiveRead } from '../../../src/shared/agent-session/view/live-read/structured-agent-session-live-read'
import {
  EMPTY_STRUCTURED_AGENT_SESSION,
  oldestStructuredAgentSessionCursor,
  reduceStructuredAgentSession,
  type StructuredAgentSessionAction
} from '../../../src/shared/agent-session/view/live-read/structured-agent-session-reducer'
import { structuredAgentSessionPayloadFingerprint } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { RuntimeRpcClient } from '../runtime'
import { accepted, operationId } from './open'

export function journal(client: RuntimeRpcClient, sessionId: string) {
  const state = signal(EMPTY_STRUCTURED_AGENT_SESSION)
  const loading = signal(false)
  function dispatch(action: StructuredAgentSessionAction) {
    state.update((previous) => reduceStructuredAgentSession(previous, action))
  }
  const live = startStructuredAgentSessionLiveRead({
    sessionId,
    textAppend: { textAppend: 1, toolOutputAppend: 1 },
    promptSuggestions: true,
    getCursor: () => state().cursor,
    applyRequests: dispatch,
    applyEvent: (event, options) => dispatch({ type: 'event', event, ...options }),
    applyError: (message, refusal) => dispatch({ type: 'error', message, refusal }),
    onContactLost: () => dispatch({ type: 'loading' }),
    onHistoryReadInvalidated: () => loading.set(false),
    subscribeRetryNow: () => () => {},
    readCurrentRequests: async (request) => {
      const piece = await client.call('agentSession.currentRequests', request)
      if (!isPiece(piece, sessionId)) {
        throw new Error('Invalid chat request page.')
      }
      return piece
    },
    subscribe: async (params, onEvent, onError) => {
      const cancel = client.subscribe(
        'agentSession.subscribe',
        params,
        (event) => {
          if (!isEvent(event, sessionId)) {
            throw new Error('Invalid chat stream or session identity.')
          }
          onEvent(event)
        },
        onError
      )
      return { unsubscribe: () => void cancel().catch(() => {}) }
    }
  })
  let active = true
  cleanup(() => {
    active = false
    live.dispose()
  })
  async function older() {
    live.flush()
    const cursor = oldestStructuredAgentSessionCursor(state())
    if (!cursor || loading() || !state().hasOlder) {
      return
    }
    const invalidated = live.captureHistoryReadGuard()
    loading.set(true)
    try {
      const result = await client.call('agentSession.history', {
        sessionId,
        direction: 'before',
        cursor,
        limit: 100
      })
      if (invalidated()) {
        return
      }
      if (!isHistory(result, sessionId)) {
        throw new Error('History has changed. Reopen this conversation and try again.')
      }
      dispatch({ type: 'older-page', requestedCursor: cursor, page: result.page })
    } finally {
      if (!invalidated()) {
        loading.set(false)
      }
    }
  }
  function fence() {
    live.flush()
    const { status, fence } = state()
    if (!active || status !== 'ready' || fence === null) {
      throw new Error('Wait for the conversation to reconnect.')
    }
    return fence
  }
  function request(
    method: string,
    fields: Record<string, unknown> = {},
    timeout = 90000,
    fingerprintMethod = method
  ) {
    const envelope = {
      sessionId,
      expectedRuntimeFence: fence(),
      clientOperationId: operationId(),
      payloadFingerprint: structuredAgentSessionPayloadFingerprint({
        sessionId,
        method: fingerprintMethod,
        fields
      })
    }
    return client.call(method, { envelope, ...fields }, timeout)
  }
  async function write(...args: Parameters<typeof request>) {
    return accepted(await request(...args))
  }
  const stopping = signal(false)
  async function stop() {
    live.flush()
    if (stopping()) {
      return
    }
    const turn = state().latestTurn?.turn
    const target = turn?.state === 'running' ? { turnId: turn.turnId } : undefined
    if (!target && !state().working) {
      return
    }
    stopping.set(true)
    try {
      await write('agentSession.cancel', target ?? {})
    } finally {
      stopping.set(false)
    }
  }
  return { state, loading, older, request, write, fence, stop, stopping }
}
