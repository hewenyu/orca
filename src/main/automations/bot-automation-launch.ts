import type { AutomationBotLauncher } from './launch/automation-launch'

export type BotAutomationSessionHost = Record<string, unknown>

export function createBotAutomationDispatcher(): AutomationBotLauncher {
  return Object.assign(
    async () => {
      throw new Error('Bot automations are disabled in Sunshine.')
    },
    { prepare: async () => {} }
  )
}
