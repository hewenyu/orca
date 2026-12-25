import { tr } from '../i18n/language'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import { makePaneKey, parsePaneKey } from '../../../src/shared/workspace-layout/stable-pane-id'
import { terminalQuickCommandMatchesWorkspaceProject } from '../../../src/shared/terminal/quick-commands/terminal-quick-command-project-scope'
import type { TerminalQuickCommand } from '../../../src/shared/terminal/quick-commands/terminal-quick-command-types'
import {
  buildTerminalQuickCommandInput,
  flattenTerminalQuickCommand,
  isTerminalAgentQuickCommand,
  isTerminalQuickCommandComplete,
  normalizeTerminalQuickCommands,
  type TerminalQuickCommandMutation
} from '../../../src/shared/terminal/quick-commands/terminal-quick-commands'
import { operationId } from '../chat/open'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'

export type Command = TerminalQuickCommand
export type Target = {
  manage?: boolean
  workspace: string
  group: string
  insert?: (text: string) => void
}
export function openCommands(app: Desktop, group: string, insert?: Target['insert']) {
  app.open({ kind: 'commands', target: { workspace: app.workspace(), group, insert } })
}
function validate(app: Desktop, target: Target) {
  if (
    app.workspace() !== target.workspace ||
    !app.dock.layoutFor(target.workspace)?.groups.some((g) => g.id === target.group)
  ) {
    throw new Error(tr('Return to the original terminal group and try again.'))
  }
}
function allowed(command: Command, repoId: string | null) {
  if (isTerminalAgentQuickCommand(command) && !isSupportedPersonalTuiAgent(command.agent)) {
    return false
  }
  return terminalQuickCommandMatchesWorkspaceProject(command, {
    commandHostId: 'local',
    targetHostId: 'local',
    targetRepoId: repoId,
    projectHostSetups: []
  })
}
export async function commands(
  app: Desktop,
  target: Target,
  mutation?: TerminalQuickCommandMutation
) {
  if (!target.manage) {
    validate(app, target)
  }
  const repoId = app.floating() ? null : (app.catalog.active()?.repoId ?? null)
  if (mutation?.type === 'upsert' && !allowed(mutation.command, repoId)) {
    throw new Error(tr('The selected command is unavailable in this workspace.'))
  }
  const reply = mutation
    ? await app.client.call('settings.updateTerminalQuickCommands', { mutation })
    : await app.client.call('settings.getTerminalQuickCommands')
  if (!record(reply) || !Array.isArray(reply.terminalQuickCommands)) {
    throw new Error(tr('Quick commands are unavailable.'))
  }
  return normalizeTerminalQuickCommands(reply.terminalQuickCommands).filter((command) =>
    allowed(command, repoId)
  )
}
export async function dispatch(app: Desktop, target: Target, command: Command, insert = false) {
  validate(app, target)
  if (
    !isTerminalQuickCommandComplete(command) ||
    !allowed(command, app.floating() ? null : (app.catalog.active()?.repoId ?? null))
  ) {
    throw new Error(tr('Review the command and its workspace before running it.'))
  }
  const { workspace, group } = target
  const worktree = `id:${workspace}`
  const tabId = crypto.randomUUID()
  const leafId = crypto.randomUUID()
  if (isTerminalAgentQuickCommand(command)) {
    if (app.floating()) {
      throw new Error(tr('Select a project before launching an agent.'))
    }
    const result = await app.client.call(
      'agent.launchReplay',
      {
        agent: command.agent,
        operationId: operationId(),
        target: { kind: 'existing', worktree },
        surface: 'terminal',
        presentation: 'focused',
        launchSource: 'quick_command',
        paneKey: makePaneKey(tabId, leafId),
        placement: { groupId: group },
        prompt: { text: command.prompt, delivery: 'submit' }
      },
      90000
    )
    if (!record(result) || !record(result.outcome) || result.outcome.kind !== 'terminal') {
      throw new Error(tr('The agent did not open a terminal.'))
    }
    const pane =
      typeof result.outcome.paneKey === 'string' ? parsePaneKey(result.outcome.paneKey) : null
    const placed =
      record(result.placement) && typeof result.placement.groupId === 'string'
        ? result.placement.groupId
        : group
    if (workspace === app.workspace()) {
      app.dock.focus(placed, pane?.tabId ?? tabId, workspace, pane?.leafId ?? leafId)
    }
    if (result.warning) {
      app.toast(String(result.warning), true)
    }
    if (record(result.prompt) && result.prompt.outcome !== 'handed-to-terminal') {
      app.toast(tr('Check the terminal before sending the prompt again.'), true)
    }
    return
  }
  const flat = flattenTerminalQuickCommand(command)
  if (insert) {
    if (!target.insert) {
      throw new Error(tr('The original terminal is no longer available.'))
    }
    target.insert(buildTerminalQuickCommandInput(flat))
    return
  }
  // One host operation owns both the layout and shell-ready startup delivery.
  const result = await app.client.call(
    'terminal.create',
    {
      worktree,
      tabId,
      leafId,
      command: flat.command,
      startupCommandDelivery: 'shell-ready',
      windowTab: true,
      windowTabCreate: {
        type: 'createTerminalTab',
        workspace,
        groupId: group,
        tabId,
        leafId,
        quickCommandLabel: command.label
      }
    },
    60000
  )
  if (!record(result) || !record(result.terminal)) {
    throw new Error(
      record(result)
        ? String(result.refused ?? result.startFailure ?? tr('Terminal start failed.'))
        : tr('Terminal start failed.')
    )
  }
  if (workspace === app.workspace()) {
    app.dock.focus(group, tabId, workspace, leafId)
  }
}
