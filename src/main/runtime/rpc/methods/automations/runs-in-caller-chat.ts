import type { AutomationBotTarget } from '../../../../../shared/automations/automation-definition'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { RpcContext } from '../../core'

export async function targetInCallerChat(
  _runtime: OrcaRuntimeService,
  _callerSessionId: string | undefined,
  bot: AutomationBotTarget,
  _once: boolean
): Promise<AutomationBotTarget> {
  return bot
}

export function withCallerHome(
  _runtime: OrcaRuntimeService,
  _callerSessionId: string | undefined,
  bot: AutomationBotTarget
): AutomationBotTarget {
  return bot
}

export function assertBotGroupRoomAutomationCaller(
  _bot: AutomationBotTarget | undefined,
  _callerSessionId: string | undefined,
  _context: RpcContext
): void {}
