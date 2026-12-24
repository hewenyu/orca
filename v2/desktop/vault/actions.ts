import { Clipboard, platform } from 'nsh'
import { Menu, type MenuItem } from 'nsh/desktop'
import {
  buildAiVaultResumeCommand,
  realHomeCodexResumeEnvDeletion
} from '../../../src/shared/ai-vault/resume/ai-vault-resume-command'
import { isAiVaultSessionResumableContent } from '../../../src/shared/ai-vault/contracts/ai-vault-types'
import { isAiVaultDeletableAgent } from '../../../src/shared/ai-vault/contracts/ai-vault-session-deletion'
import { draftMenu } from '../chat/open'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { agentNames, localCommand } from '../workspaces/agents'
import type { History } from './history'
import { sessions, type Session, type Row } from './records'

function identity(row: Session) {
  return { agent: row.agent, filePath: row.filePath, sessionId: row.sessionId }
}
async function verify(app: Desktop, item: Session) {
  const reply = await app.client.call(
    'aiVault.listSessions',
    {
      force: true,
      unlimited: true,
      ...(item.cwd ? { scopePaths: [item.cwd], scopeOnly: true } : {})
    },
    150000
  )
  const current = record(reply)
    ? sessions(reply.sessions, []).find(
        (row) =>
          row.id === item.id &&
          row.agent === item.agent &&
          row.filePath === item.filePath &&
          row.sessionId === item.sessionId
      )
    : undefined
  if (
    !current ||
    current.modifiedAt !== item.modifiedAt ||
    current.updatedAt !== item.updatedAt ||
    current.cwd !== item.cwd ||
    current.structuredSession?.sessionId !== item.structuredSession?.sessionId
  ) {
    throw new Error('The conversation changed or moved. Refresh history and try again.')
  }
  return current
}
function remove(app: Desktop, h: History, item: Session) {
  app.open({
    kind: 'confirm',
    title: 'Delete session?',
    description: `Permanently remove “${item.title}” from ${agentNames[item.agent]} on this computer? This cannot be undone.`,
    action: 'Delete',
    async run() {
      const current = await verify(app, item)
      if (current.structuredSession) {
        throw new Error('Manage native conversations from their chat tab.')
      }
      const result = await app.client.call('aiVault.deleteSession', identity(current), 60000)
      if (!record(result) || result.outcome !== 'deleted') {
        throw new Error(
          record(result)
            ? String(result.error ?? result.reason ?? 'Session could not be deleted.')
            : 'Deletion was not confirmed.'
        )
      }
      h.refresh()
    }
  })
}
async function copy(app: Desktop, value: string) {
  await Clipboard.writeText(value)
  app.toast('Copied to clipboard')
}
async function prompt(app: Desktop, row: Session) {
  const result = await app.client.call('aiVault.getFirstUserPrompt', {
    ...identity(row),
    codexHome: row.codexHome
  })
  if (!record(result) || typeof result.prompt !== 'string' || !result.prompt) {
    throw new Error('No opening message was found.')
  }
  return result.prompt
}
async function handoff(app: Desktop, item: Session, full: boolean) {
  const workspace = app.catalog.activeId()
  const result = await app.client.call('aiVault.prepareSessionHandoffPrompt', {
    ...identity(item),
    title: item.title,
    cwd: item.cwd,
    lastUserPrompt: item.lastUserPrompt,
    previewMessages: item.previewMessages.slice(-200).map(({ text, role }) => ({ text, role }))
  })
  const text = record(result) ? (full ? result.full : result.focused) : undefined
  if (typeof text !== 'string' || !text) {
    throw new Error('No handoff is available for this session.')
  }
  if (app.catalog.activeId() !== workspace) {
    throw new Error('Return to the original workspace to prepare the handoff.')
  }
  await Menu.popup([
    { label: 'Copy handoff', onSelect: () => app.run(copy(app, text)) },
    { type: 'separator' },
    ...draftMenu(app, text)
  ])
}
async function reveal(app: Desktop, target: NonNullable<Row['structured']>) {
  const origin = app.catalog.activeId()
  const result = await app.client.call(
    'agentSession.reveal',
    { sessionId: target.sessionId },
    60000
  )
  if (
    !record(result) ||
    result.ok !== true ||
    result.sessionId !== target.sessionId ||
    result.workspaceId !== target.workspaceId
  ) {
    throw new Error('This host could not reopen the original chat.')
  }
  if (app.catalog.activeId() !== origin) {
    return
  }
  const id = target.workspaceId
  if (!app.catalog.worktrees().some((w) => w.id === id && !w.isArchived)) {
    throw new Error('The original workspace is no longer available.')
  }
  app.select(id)
  const layout = app.dock.layoutFor(id)
  const tab = layout?.tabs.find(
    (t) => t.kind === 'agent-session' && t.entityId === target.sessionId
  )
  const group = tab && layout?.groups.find((g) => g.tabIds.includes(tab.id))
  if (tab && group) {
    app.dock.focus(group.id, tab.id, id)
  }
}
async function command(app: Desktop, item: Session, launch = false) {
  if (platform.os !== 'linux') {
    throw new Error('This terminal launch is currently supported on Linux.')
  }
  if (item.structuredSession || !item.sessionId || item.accountWslDistro || item.accountHome) {
    throw new Error('Open this session in its original account.')
  }
  const prepared = await app.client.call('aiVault.prepareSessionResume', {
    ...identity(item),
    codexHome: item.codexHome
  })
  if (!record(prepared) || typeof prepared.useRealCodexHome !== 'boolean') {
    throw new Error('Could not prepare the local session.')
  }
  const codexHome = prepared.useRealCodexHome
    ? null
    : typeof prepared.substituteCodexHome === 'string'
      ? prepared.substituteCodexHome
      : item.codexHome
  const deletion = realHomeCodexResumeEnvDeletion({ agent: item.agent, codexHome })
  const line = buildAiVaultResumeCommand({
    ...identity(item),
    cwd: item.cwd,
    platform: 'linux',
    commandOverride: launch ? await localCommand(app, item.agent) : undefined,
    resumeFilePath: item.filePath,
    codexHome,
    clearEnvNames: deletion.envToDelete
  })
  if (/[\p{Cc}]/u.test(line)) {
    throw new Error('The resume command contains control characters.')
  }
  return line
}
async function terminal(app: Desktop, row: Session) {
  const workspace = app.catalog.activeId()
  const groupId = app.dock.group()
  const item = await verify(app, row)
  const line = await command(app, item, true)
  if (
    !workspace ||
    app.workspace() !== workspace ||
    !app.dock.layoutFor(workspace)?.groups.some((g) => g.id === groupId)
  ) {
    throw new Error('Return to the original workspace to continue.')
  }
  const tabId = crypto.randomUUID()
  const leafId = crypto.randomUUID()
  const reply = await app.client.call(
    'terminal.create',
    {
      worktree: `id:${workspace}`,
      tabId,
      leafId,
      command: line,
      startupCommandDelivery: 'shell-ready',
      windowTab: true,
      windowTabCreate: { type: 'createTerminalTab', workspace, groupId, tabId, leafId }
    },
    60000
  )
  if (!record(reply) || !record(reply.terminal)) {
    throw new Error('Could not start the terminal.')
  }
  if (app.workspace() === workspace) {
    app.dock.focus(groupId, tabId, workspace, leafId)
  }
}
export function resume(app: Desktop, row: Row) {
  if (row.structured) {
    app.run(reveal(app, row.structured))
  } else if (row.session) {
    const session = row.session
    app.open({
      kind: 'confirm',
      title: `Resume in ${agentNames[session.agent]}?`,
      description: `Open “${session.title}” in a new terminal in ${session.cwd || 'the active workspace'}?`,
      danger: false,
      action: 'Resume',
      run: () => terminal(app, session)
    })
  }
}
export function canResume(row: Row) {
  return (
    !!row.structured ||
    !!(row.session && !row.session.subagent && isAiVaultSessionResumableContent(row.session))
  )
}
export function actions(app: Desktop, h: History, row: Row) {
  const item = row.session
  const items: MenuItem[] = [
    { label: 'Copy session ID', onSelect: () => app.run(copy(app, row.sessionId)) }
  ]
  if (item) {
    items.push(
      {
        label: 'Copy opening message',
        onSelect: () => app.run(prompt(app, item).then((text) => copy(app, text)))
      },
      { label: 'Copy transcript path', onSelect: () => app.run(copy(app, item.filePath)) }
    )
    if (!row.structured && !item.subagent) {
      items.push({
        label: 'Copy resume command',
        onSelect: () => app.run(command(app, item).then((text) => copy(app, text)))
      })
    }
    items.push(
      { type: 'separator' },
      { label: 'Prepare handoff…', onSelect: () => app.run(handoff(app, item, false)) },
      {
        label: 'Prepare full transcript handoff…',
        onSelect: () => app.run(handoff(app, item, true))
      }
    )
    if (!row.structured && !item.subagent && isAiVaultDeletableAgent(item.agent)) {
      items.push(
        { type: 'separator' },
        { label: 'Delete session…', onSelect: () => remove(app, h, item) }
      )
    }
  }
  app.run(Menu.popup(items))
}
