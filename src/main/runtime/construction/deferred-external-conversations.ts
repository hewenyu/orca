import type { RpcCallerScope } from '../rpc/callers/rpc-caller-scope'

export type ExternalConversationSeam = null
export type SlackMirror = null

export function deferredExternalConversations(_store: unknown, _runtime: unknown) {
  return {
    current: (): null => null,
    slackMirror: (): null => null,
    threadSeen: (_sessionId: string, _reader?: RpcCallerScope) => {}
  }
}
