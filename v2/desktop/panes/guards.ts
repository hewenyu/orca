import type { Desktop } from '../shell/desktop'
import type { Tab } from './layout'
import { record } from '../shell/records'
import { tr } from '../i18n/language'
import { orcaChatDeleteRefusalText } from '../../../src/shared/agent-session/chat-deletion/orca-chat-delete'

export function requestDeleteChat(app: Desktop, tab: Tab) {
  const id = app.workspace()
  const sessionId = tab.entityId
  if (tab.kind !== 'agent-session') {
    return
  }
  async function run() {
    if (app.dock.layoutFor(id)?.tabs.find((t) => t.id === tab.id)?.entityId !== sessionId) {
      throw new Error(tr('The chat changed. Try again.'))
    }
    if (app.drafts.busy(sessionId)) {
      throw new Error(tr('Wait for the chat to finish sending.'))
    }
    const result = await app.client.call('agentSession.delete', { sessionId })
    if (!record(result) || result.outcome !== 'deleted') {
      const reason = record(result) ? result.reason : undefined
      throw new Error(
        orcaChatDeleteRefusalText(
          (_key, text) => tr(text),
          reason === 'group' || reason === 'home' || reason === 'workers' || reason === 'not-found'
            ? reason
            : 'unavailable'
        )
      )
    }
    app.drafts.discard(sessionId)
  }
  if (!app.prefs.device.flag('confirmChat') && !app.drafts.dirty(sessionId) && !tab.isPinned) {
    app.run(run())
    return
  }
  app.open({
    kind: 'confirm',
    title: tr('Delete chat?'),
    description: tr(
      'This permanently deletes the chat and its drafts on this host. The agent’s own transcript stays on disk.'
    ),
    action: tr('Delete'),
    run
  })
}

function key(tab: Tab) {
  return JSON.stringify([
    tab.id,
    tab.entityId,
    tab.isPinned,
    tab.terminal?.panes.map((p) => [p.leafId, p.ptyId, p.terminalHandle, p.ptyGeneration])
  ])
}
async function checkWork(app: Desktop, tab: Tab, leafId?: string) {
  if (!app.prefs.device.flag('confirmRunning')) {
    return false
  }
  if (tab.kind === 'agent-session') {
    return app.drafts.working.get(tab.entityId)?.() ?? true
  }
  const panes = tab.terminal?.panes.filter((p) => !leafId || p.leafId === leafId) ?? []
  const verdicts = await Promise.all(
    panes.map(async (p) => {
      if (!p.ptyId) {
        return p.status === 'starting'
      }
      if (!p.terminalHandle) {
        return true
      }
      try {
        const reply = await app.client.call(
          'terminal.inspectProcess',
          { terminal: p.terminalHandle, scanChildProcesses: true },
          2500
        )
        const result = record(reply) ? reply.process : null
        if (!record(result) || result.hasChildProcesses !== false) {
          return true
        }
        if (result.runningWork !== undefined) {
          return result.runningWork !== 'idle'
        }
        return result.childProcessEvidence !== 'no-children'
      } catch {
        return true
      }
    })
  )
  return verdicts.some(Boolean)
}

export async function guardClose(app: Desktop, workspace: string, tab: Tab, leafId?: string) {
  const pinned = !!tab.isPinned && app.prefs.device.flag('confirmPinned') && !leafId
  const active = await checkWork(app, tab, leafId)
  const same = () => {
    const now = app.dock.layoutFor(workspace)?.tabs.find((t) => t.id === tab.id)
    return now && key(now) === key(tab)
  }
  async function run() {
    if (!same()) {
      throw new Error(tr('The tab changed. Try again.'))
    }
    if (
      app.documents.dirty().has(tab.entityId) ||
      app.drafts.dirty(tab.entityId) ||
      app.drafts.busy(tab.entityId) ||
      app.reviews.list(tab.id).some((row) => row.text.trim())
    ) {
      throw new Error(tr('There are unsaved changes. Try closing the tab again.'))
    }
    if (leafId) {
      return app.dock.command('closePane', { tabId: tab.id, leafId }, workspace)
    }
    return app.dock.command('closeTabs', { tabIds: [tab.id], recordClose: 'user' }, workspace)
  }
  if (!same() || workspace !== app.workspace() || app.surface()) {
    return
  }
  if (!pinned && !active) {
    return run()
  }
  app.open({
    kind: 'confirm',
    title: tr(pinned ? 'Close pinned tab?' : leafId ? 'Close pane?' : 'Close tab?'),
    description: tr(
      active ? 'This may stop a running agent or command.' : 'This tab is pinned. Close it anyway?'
    ),
    action: tr('Close'),
    run
  })
}
