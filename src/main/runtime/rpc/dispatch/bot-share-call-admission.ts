import type { OrcaRuntimeService } from '../../orca-runtime'
import type { RpcMethodShare } from '../../../../shared/bots/bot-share-rpc-methods'
import type { BotShareCallerScope } from '../callers/rpc-caller-scope'

export type BotShareRefusal =
  | 'bot_not_found'
  | 'session_not_found'
  | 'method_not_found'
  | 'path_not_found'

export async function refuseBotShareCall(
  _runtime: OrcaRuntimeService,
  _scope: BotShareCallerScope,
  _share: RpcMethodShare,
  _params: unknown
): Promise<BotShareRefusal | null> {
  return 'method_not_found'
}

export async function admitBotShareCall(
  _runtime: OrcaRuntimeService,
  _scope: BotShareCallerScope,
  _share: RpcMethodShare,
  _params: unknown
): Promise<{ refusal: BotShareRefusal } | { params: unknown }> {
  return { refusal: 'method_not_found' }
}
