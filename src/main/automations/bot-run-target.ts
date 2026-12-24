import type { Bot } from '../../shared/bot-types'
import {
  automationRunFailure,
  type AutomationRunFailure
} from '../../shared/automations/history/automation-run-failure-copy'

export type AutomationBotRunTarget = {
  ok: true
  bot: Bot
  cwd: string
  workspaceId: string
  homeWorkspaceId: string
  folderWorkspaceId: string
}

export type BotRunTarget =
  | AutomationBotRunTarget
  | ({ ok: false } & AutomationRunFailure)

export function resolveBotRunTarget(_store: unknown, _automation: unknown): BotRunTarget {
  return { ok: false, ...automationRunFailure('botsOff') }
}

export function resolveBotAutomationRunTarget(_store: unknown, _target: unknown): BotRunTarget {
  return { ok: false, ...automationRunFailure('botsOff') }
}
