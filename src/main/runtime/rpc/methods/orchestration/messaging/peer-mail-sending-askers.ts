import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { OrchestrationEntryCaller } from '../../../../orchestration/addressing/orchestration-caller-identity'
import type { BotRequestAsker } from '../../../../../../shared/bots/bot-acts-for'

export async function peerMailSendingAskers(
  _runtime: OrcaRuntimeService,
  _orchestrationCaller: OrchestrationEntryCaller | undefined,
  _caller: { address: string; paneKey: string | null },
  _mail: { to: string; chat?: string; item?: string }
): Promise<BotRequestAsker[] | undefined> {
  return undefined
}
