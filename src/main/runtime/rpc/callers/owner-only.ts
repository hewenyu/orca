import type { RpcContext } from '../core'
import { isAgentRpcCaller } from './rpc-caller-identity'

export function ownerOnly(
  context: Pick<RpcContext, 'caller' | 'callerScope' | 'plugin'>,
  message: string
): void {
  if (
    context.callerScope?.kind === 'bot-share' ||
    context.plugin !== undefined ||
    (context.caller !== undefined && isAgentRpcCaller(context.caller))
  ) {
    throw new Error(message)
  }
}
