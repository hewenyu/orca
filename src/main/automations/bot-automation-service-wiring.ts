import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AutomationService } from './automation-service'
import type { AutomationBotLauncher } from './launch/automation-launch'

export function botAutomationServiceOptions(_runtime: OrcaRuntimeService) {
  const botDispatcher: AutomationBotLauncher = Object.assign(
    async () => {
      throw new Error('Bot automations are disabled in Sunshine.')
    },
    { prepare: async () => {} }
  )
  return {
    botDispatcher,
    onRunRefused: () => {},
    onRunNotLaunched: () => {}
  }
}

export function bindBotAutomations(
  service: AutomationService,
  _store: Store,
  runtime: OrcaRuntimeService
): void {
  runtime.inAutomationLane = (automationId, operation) =>
    service.runInAutomationLane(automationId, operation)
}
