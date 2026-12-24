import type { AutomationServiceOptions } from '../../automations/automation-service-options'
import type { AutomationService } from '../../automations/automation-service'
import type { StructuredMailOwner } from '../orchestration/mailbox/structured-pointer/structured-mailbox-pointer-host-contract'

export type BotSubsystemsModule = {
  createRuntimeAutomationService?: (options: AutomationServiceOptions) => AutomationService
  installConnectorHost?: (options: unknown) => {
    refreshLinearLogins?: () => void
    stop?: () => void
  }
  botMailOwner?: (runtime: unknown) => StructuredMailOwner
  listLocalBotGroupsForOwnership?: (runtime: unknown) => unknown[]
  startBotGroupsSoon?: (runtime: unknown, isCurrent: () => boolean) => void
  assertBotGroupQueuedMessageAllowed?: (
    runtime: unknown,
    sessionId: string,
    messageId: string
  ) => void
  remoteRoomMailArrived?: (groups: unknown, groupId: string) => void
  runtimeBotGroups?: (runtime: unknown) => { removeBot: (botId: string) => Promise<void> }
}

const EMPTY_SUBSYSTEMS: BotSubsystemsModule = {}

export function loadedBotSubsystems(): BotSubsystemsModule | null {
  return null
}

export function requireLoadedBotSubsystems(): BotSubsystemsModule {
  return EMPTY_SUBSYSTEMS
}

export function whenBotSubsystemsLoaded(_run: (subsystems: BotSubsystemsModule) => void): void {}

export function loadBotSubsystems(): Promise<BotSubsystemsModule> {
  return Promise.resolve(EMPTY_SUBSYSTEMS)
}
