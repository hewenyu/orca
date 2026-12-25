import { tr } from '../i18n/language'
import { currentWindow } from 'nsh/desktop'
import { createCommandDetailAuthority } from '../../../src/shared/agent-session/view/live-read/command-detail-authority'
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
  const window = currentWindow()
  const commands = createCommandDetailAuthority()
  const scope = (generation: number) => ({ transport: commands, generation })
  const live = startStructuredAgentSessionLiveRead({
    sessionId,
    textAppend: { textAppend: 1, toolOutputAppend: 1 },
    promptSuggestions: true,
    liveTextViewer: {
      supported: true,
      shown: () => {
        const state = window.state()
        return state ? state.visible && !state.minimized : true
      },
      subscribeShown: (listener) => window.on('modeChange', listener),
      subscribeRefresh: (refresh) =>
        window.on('focusChange', ({ focused }) => {
          if (focused) {
            refresh()
          }
        }),
      setShown: (viewerId, shown, seq) =>
        client.call('agentSession.liveTextShown', { sessionId, viewerId, shown, seq })
    },
    credit: {
      openGenerationAdvanced: (generation) => commands.invalidate(scope(generation)),
      subscribeCursor: (generation, cursor) => commands.seed(scope(generation), cursor),
      observeFrame: (event, generation) => commands.observe(scope(generation), event)
    },
    getCursor: () => state().cursor,
    applyRequests: dispatch,
    applyEvent: (event, options) => dispatch({ type: 'event', event, ...options }),
    applyError: (message, refusal) => dispatch({ type: 'error', message, refusal }),
    onContactLost: () => {
      commands.invalidate(null)
      dispatch({ type: 'loading' })
    },
    onHistoryReadInvalidated: () => loading.set(false),
    subscribeRetryNow: () => () => {},
    readCurrentRequests: async (request) => {
      const piece = await client.call('agentSession.currentRequests', request)
      if (!isPiece(piece, sessionId)) {
        throw new Error(tr('Invalid chat request page.'))
      }
      return piece
    },
    subscribe: async (params, onEvent, onError) => {
      const cancel = client.subscribe(
        'agentSession.subscribe',
        params,
        (event) => {
          if (!isEvent(event, sessionId)) {
            throw new Error(tr('Invalid chat stream or session identity.'))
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
    commands.invalidate(null)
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
        throw new Error(tr('History has changed. Reopen this conversation and try again.'))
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
      throw new Error(tr('Wait for the conversation to reconnect.'))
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
  return { state, commands, loading, older, request, write, fence, stop, stopping }
}
