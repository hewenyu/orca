import type { OrcaRuntimeService } from '../orca-runtime'
import type { OrchestrationDb } from '../orchestration/db/orchestration-db'
import type { StructuredMailOwner } from '../orchestration/mailbox/structured-pointer/structured-mailbox-pointer-host-contract'
import type { BotSubsystemsModule } from './bot-subsystems-slot'

export function botHostInstaller(_runtime: OrcaRuntimeService) {
  return (_install: (bots: BotSubsystemsModule) => void): void => {}
}

export function restoreBotGroups(_runtime: OrcaRuntimeService, _isCurrent: () => boolean): void {}

export function localBotGroupsForOwnership(_runtime: OrcaRuntimeService): never[] {
  return []
}

export function assertBotGroupQueuedMessage(
  _runtime: OrcaRuntimeService,
  _sessionId: string,
  _messageId: string
): void {}

export function lazyBotMailOwner(_runtime: OrcaRuntimeService): StructuredMailOwner {
  return {
    mailHeld: () => false,
    beforeSend: () => {},
    narrowBatch: (_sessionId, messages) => ({ messages, ended: [] })
  }
}

export function takeBotGroupRoomMail(
  _runtime: OrcaRuntimeService,
  _groupId: string,
  _getDb: () => OrchestrationDb | null
): void {}
