import { tr } from '../i18n/language'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/records'
import { requestCloseTab } from '../panes/close'
import { tabName } from '../panes/PaneCard'
import { openCommands } from '../console/commands'
import { openChat } from '../chat/open'
import { mutations } from '../explorer/mutations'
import { defaultAgent, disabled, chatLaunch, localAgents } from '../settings/agents'
import type { Agent } from '../workspaces/agents'
import type { Handlers } from './dispatch'

async function reopen(app: Desktop) {
  const id = app.workspace()
  const response = await app.client.call('session.tabs.reopenClosed', { worktree: `id:${id}` })
  if (!record(response) || response.reopened !== true || typeof response.tabId !== 'string') {
    app.toast(tr('No closed tabs to reopen.'))
    return
  }
  const group = app.dock
    .layoutFor(id)
    ?.groups.find((g) => g.tabIds.includes(String(response.tabId)))
  if (group && app.workspace() === id) {
    app.dock.focus(group.id, response.tabId, id)
  }
}
function closeEditors(app: Desktop) {
  const id = app.workspace()
  const eligible = () =>
    app.dock
      .layoutFor(id)
      ?.tabs.filter(
        (t) =>
          t.kind === 'editor' &&
          !t.isPinned &&
          !app.documents.dirty().has(t.entityId) &&
          !app.documents.find(t.entityId)?.saving()
      )
      .map((t) => t.id) ?? []
  const ids = eligible()
  if (!ids.length) {
    app.toast(tr('No saved, unpinned editors to close.'))
    return
  }
  app.open({
    kind: 'confirm',
    title: tr('Close editor tabs?'),
    description: tr('Unsaved and pinned editors will stay open.'),
    action: tr('Close'),
    run: async () => {
      const current = eligible()
      if (app.workspace() !== id || ids.some((tab) => !current.includes(tab))) {
        throw new Error(tr('The open editors changed.'))
      }
      await app.dock.command('closeTabs', { tabIds: ids, recordClose: 'user' }, id)
    }
  })
}
export function tabActions(app: Desktop) {
  const { dock } = app
  const group = () => dock.group()
  const ids = () => dock.layout()?.groups.find((g) => g.id === group())?.tabIds ?? []
  const active = () => dock.tab(group())
  function cycle(step: number, terminals = false) {
    const kind = terminals ? 'terminal' : active()?.kind
    const tabs = dock.layout()?.tabs
    const list = ids().filter((id) => tabs?.some((t) => t.id === id && t.kind === kind))
    const previous = list.indexOf(active()?.id ?? '')
    if (list.length) {
      dock.focus(group(), list[previous === -1 ? 0 : (previous + step + list.length) % list.length])
    }
  }
  function move(delta: number) {
    const tab = active()
    if (!tab) {
      return
    }
    const index = ids().indexOf(tab.id) + delta
    const target = dock.layout()?.tabs.find((t) => t.id === ids()[index])
    if (!target || !!target.isPinned !== !!tab.isPinned) {
      return
    }
    app.command('moveTab', { tabId: tab.id, toGroupId: group(), index, isPinned: !!tab.isPinned })
  }
  function launch(agent?: Agent) {
    if (!agent || disabled(app, agent)) {
      app.open({ kind: 'omnibox', group: group() })
      return
    }
    app.run(
      chatLaunch(app, agent)
        ? openChat(app, agent, '', group())
        : dock.newTerminal(group(), undefined, false, agent)
    )
  }
  const actions: Handlers = {
    'tab.newTerminal': () => app.run(dock.newTerminal()),
    'tab.newAgent': () => launch(defaultAgent(app)),
    'tab.newMarkdown': () => {
      const op = mutations(app)
      app.open({
        kind: 'title',
        title: tr('New Markdown file'),
        initial: 'Untitled.md',
        save: (name) => op.add(/\.(md|markdown)$/i.test(name) ? name : `${name}.md`, false)
      })
    },
    'tab.openMarkdown': () => app.open({ kind: 'quick', query: '.md' }),
    'tab.openQuickCommandsMenu': () => openCommands(app, group()),
    'tab.close': () => {
      const tab = active()
      if (tab) {
        requestCloseTab(app, tab.id)
      } else if (group()) {
        app.command('closeEmptyGroup', { groupId: group() })
      }
    },
    'tab.closeAll': () => closeEditors(app),
    'tab.reopenClosed': () => app.run(reopen(app)),
    'tab.rename': () => {
      const tab = active()
      const id = app.workspace()
      if (tab) {
        app.open({
          kind: 'title',
          title: tr('Rename tab'),
          initial: tabName(app, tab),
          save: (text) =>
            dock.command('renameTab', { tabId: tab.id, kind: 'custom', title: text || null }, id)
        })
      }
    },
    'tab.previousRecent': () => dock.cycle(false, app.prefs.device.choice('tabOrder') === 'recent'),
    'tab.nextAllTypes': () => dock.cycle(false, false),
    'tab.previousAllTypes': () => dock.cycle(true, false),
    'tab.nextSameType': () => cycle(1),
    'tab.previousSameType': () => cycle(-1),
    'tab.nextTerminal': () => cycle(1, true),
    'tab.previousTerminal': () => cycle(-1, true),
    'tab.moveLeft': () => move(-1),
    'tab.moveRight': () => move(1)
  }
  for (const agent of localAgents) {
    if (!disabled(app, agent)) {
      actions[`tab.newAgent.${agent}`] = () => launch(agent)
    }
  }
  return {
    actions,
    select: (index: number) => {
      const tab = ids()[index]
      if (tab) {
        dock.focus(group(), tab)
      }
    }
  }
}
