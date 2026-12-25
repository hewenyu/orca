import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { randomUUID } from 'node:crypto'
import type { WebSocket } from 'ws'
import {
  getSubscriptionId,
  isEndResult
} from '../../../../shared/remote-runtime/control/remote-runtime-shared-control-protocol'
import { z } from 'zod'
import { desktopRuntimeDispatchOptions } from '../../../ipc/runtime-client/desktop-renderer-runtime-capabilities'
import { OWNER_RPC_CALLER_SCOPE } from '../callers/rpc-caller-scope'
import { successResponse } from '../responses/rpc-response'
import type { LocalDesktopConnection } from '../transports/websocket/local-desktop'
import { classifyRuntimeLongPoll } from './runtime-rpc-long-poll'
import { RuntimeRpcWebSocketDispatch } from './runtime-rpc-websocket-dispatch'

const desktopRequest = lazyZodSchema(() =>
  z.looseObject({
    id: z.string().min(1),
    method: z.string().min(1),
    params: z.unknown().optional()
  })
)
const cancelParams = lazyZodSchema(() => z.object({ id: z.string().min(1) }))

export class RuntimeRpcDesktopDispatch extends RuntimeRpcWebSocketDispatch {
  protected connectDesktop(ws: WebSocket): LocalDesktopConnection {
    const socketId = randomUUID()
    const localDesktopConnection = {}
    const requests = new Map<string, AbortController>()
    let multiplexId: string | undefined

    return {
      close: () => {
        for (const controller of requests.values()) {
          controller.abort()
        }
        this.runtime.cleanupSubscriptionsForConnection(socketId)
        this.binaryMessageRouter.deleteConnection(socketId)
      },
      message: (message, reply) => {
        if (this.idleStopFenced || this.candidateFenced) {
          if (typeof message === 'string') {
            reply(JSON.stringify(this.idleStopRefusal(message)))
          }
          return
        }
        if (typeof message !== 'string') {
          this.binaryMessageRouter.dispatch(socketId, message)
          return
        }
        let parsed: unknown
        try {
          parsed = JSON.parse(message)
        } catch {
          reply(JSON.stringify(this.buildError('unknown', 'bad_request', 'Invalid JSON')))
          return
        }
        const result = desktopRequest.safeParse(parsed)
        if (!result.success) {
          reply(JSON.stringify(this.buildError('unknown', 'bad_request', 'Invalid request')))
          return
        }
        const request = { ...result.data, authToken: '' }
        const { id, method } = request
        const fail = (code: string, reason: string): void =>
          reply(JSON.stringify(this.buildError(id, code, reason)))
        if (requests.has(id)) {
          return fail('bad_request', 'Duplicate request id')
        }
        if (method === 'rpc.cancel') {
          const params = cancelParams.safeParse(request.params)
          if (!params.success) {
            return fail('bad_request', 'Missing target id')
          }
          const target = requests.get(params.data.id)
          target?.abort()
          reply(
            JSON.stringify(
              successResponse(
                id,
                { runtimeId: this.runtime.getRuntimeId() },
                { cancelled: !!target }
              )
            )
          )
          return
        }
        if (requests.size >= 128 || (method === 'terminal.multiplex' && multiplexId)) {
          return fail('runtime_busy', 'Desktop connection capacity reached')
        }
        const longPoll = classifyRuntimeLongPoll(request)
        const refusal = this.admitLongPoll(longPoll)
        if (refusal) {
          return fail('runtime_busy', refusal)
        }
        const controller = new AbortController()
        requests.set(id, controller)
        if (method === 'terminal.multiplex') {
          multiplexId = id
        }
        const { signal } = controller
        let subscriptionId: string | null = null
        const cleanupStream = () => {
          if (subscriptionId) {
            const owned = subscriptionId
            subscriptionId = null
            this.runtime.cleanupSubscriptionIfOwnedByConnection(owned, socketId)
          }
        }
        const release = (): void => {
          if (requests.get(id) !== controller) {
            return
          }
          requests.delete(id)
          this.releaseLongPoll(longPoll)
          if (signal.aborted) {
            cleanupStream()
          }
          if (multiplexId === id) {
            multiplexId = undefined
            this.runtime.cleanupSubscription(`terminal-multiplex:${socketId}`)
          }
        }
        signal.addEventListener('abort', release, { once: true })
        void this.trackClientRequest(async () => {
          await this.dispatcher.ensureMethodLoaded(method)
          if (signal.aborted) {
            return
          }
          const admin = method.startsWith('pairing.')
            ? this.ownerPairingAdmin('desktop')
            : undefined
          await this.dispatcher.dispatchStreamingObjects(
            request,
            (answer) => {
              if (
                answer.ok &&
                answer.streaming &&
                !isEndResult(answer.result) &&
                (method === 'notifications.subscribe' ||
                  method === 'runtime.clientEvents.subscribe' ||
                  method === 'accounts.subscribe')
              ) {
                subscriptionId ??= getSubscriptionId(answer.result)
                if (signal.aborted) {
                  cleanupStream()
                  return
                }
              }
              if (requests.get(id) !== controller) {
                return
              }
              reply(JSON.stringify(answer))
              if (
                !answer.ok ||
                !answer.streaming ||
                (isEndResult(answer.result) && method !== 'terminal.multiplex')
              ) {
                release()
              }
            },
            {
              ...desktopRuntimeDispatchOptions(socketId, signal, method),
              localDesktopConnection,
              callerScope: OWNER_RPC_CALLER_SCOPE,
              pairingAdmin: admin
                ? {
                    ...admin,
                    listenerHost: admin.mobileAccess ? '::' : (this.pinnedBindHost ?? '0.0.0.0'),
                    observeDevices: (callback) => {
                      this.pairedDeviceListeners.add(callback)
                      return () => this.pairedDeviceListeners.delete(callback)
                    }
                  }
                : undefined,
              connectionSignal: signal,
              sendBinary: (bytes) => {
                if (signal.aborted || ws.readyState !== ws.OPEN) {
                  return false
                }
                ws.send(bytes)
                return true
              },
              registerBinaryStreamHandler: (streamId, handler) =>
                this.registerBinaryStreamHandler(socketId, streamId, handler),
              registerBinaryMessageHandler: (handler) =>
                this.registerBinaryMessageHandler(socketId, handler)
            }
          )
        }).catch(() => {
          if (!signal.aborted) {
            fail('internal_error', 'Desktop RPC failed')
          }
          release()
        })
      }
    }
  }
}
