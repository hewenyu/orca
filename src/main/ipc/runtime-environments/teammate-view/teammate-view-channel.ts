import { randomUUID } from 'node:crypto'
import { BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { OrcaRuntimeService } from '../../../runtime/orca-runtime'
import type { RpcResponse } from '../../../runtime/rpc/core'
import type { RpcDispatcher } from '../../../runtime/rpc/dispatcher'
import { mapRuntimeError } from '../../../runtime/rpc/responses/rpc-response'

export type TeammateViewHost = {
  runtime: Pick<
    OrcaRuntimeService,
    | 'bots'
    | 'getRuntimeId'
    | 'onBotsWritten'
    | 'cleanupSubscriptionsForConnection'
    | 'forgetClientNavigationState'
  >
  dispatcher: Pick<RpcDispatcher, 'dispatch' | 'dispatchStreamingObjects'>
}

export type TeammateViewStreamSink = {
  response: (response: RpcResponse) => void
  binary: (bytes: Uint8Array<ArrayBufferLike>) => void
  ended: () => void
}

export type TeammateViewStream = {
  sendBinary: (bytes: Uint8Array<ArrayBufferLike>) => boolean
  sendRequest: (method: string, params: unknown) => Promise<RpcResponse>
  close: () => void
}

type TeammateViewRetentionListener = (isActive: (selector: string) => boolean) => void

let host: TeammateViewHost | null = null
const retentionListeners = new Set<TeammateViewRetentionListener>()

export function onTeammateViewRetentionChange(listener: TeammateViewRetentionListener): () => void {
  retentionListeners.add(listener)
  return () => {
    retentionListeners.delete(listener)
  }
}

export function setTeammateViewHost(next: TeammateViewHost | null): void {
  for (const listener of retentionListeners) {
    listener(() => false)
  }
  host = next
}

export function isHostWindowDocument(
  event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>
): boolean {
  return (
    !event.sender.isDestroyed() &&
    event.senderFrame !== null &&
    event.senderFrame === event.sender.mainFrame &&
    event.sender.getType() === 'window' &&
    BrowserWindow.fromWebContents(event.sender)?.webContents === event.sender
  )
}

export function refusal(id: string): RuntimeRpcResponse<unknown> {
  return mapRuntimeError(
    id,
    { runtimeId: host?.runtime.getRuntimeId() ?? '' },
    new Error('unknown_tab_list_person')
  )
}

export async function answerTeammateViewCall(
  _args: { selector: string; method: string; params?: unknown },
  _fromWindow: boolean
): Promise<RuntimeRpcResponse<unknown>> {
  return refusal(`teammate-view:${randomUUID()}`)
}

export async function answerTeammateViewStatus(
  _selector: string,
  _fromWindow: boolean
): Promise<RuntimeRpcResponse<RuntimeStatus>> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: error response satisfies RuntimeRpcResponse<RuntimeStatus>.
  return refusal(`teammate-view:${randomUUID()}`) as RuntimeRpcResponse<RuntimeStatus>
}

export function openTeammateViewStream(
  _selector: string,
  _fromWindow: boolean,
  _request: { id: string; method: string; params?: unknown; clientCapabilities?: readonly string[] },
  _sink: TeammateViewStreamSink
): TeammateViewStream | null {
  return null
}
