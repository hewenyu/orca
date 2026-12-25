import { tr } from '../i18n/language'
import { Clipboard } from 'nsh'
import type { Desktop } from '../shell/desktop'
import type { Tab } from '../panes/layout'
import type { ConsoleActions } from '../console/Console'
import { bind, type Handlers } from './dispatch'

export function switchConversation(app: Desktop, group: string) {
  const layout = app.dock.layout()
  const inGroup = layout?.groups.find((g) => g.id === group)?.tabIds ?? []
  const kind = app.dock.tab(group)?.kind === 'terminal' ? 'agent-session' : 'terminal'
  const other = layout?.tabs
    .filter((t) => inGroup.includes(t.id) && t.kind === kind)
    .sort((a, b) => b.createdAt - a.createdAt)[0]
  if (other) {
    app.dock.focus(group, other.id)
  } else if (kind === 'terminal') {
    app.run(app.dock.newTerminal(group))
  } else {
    app.open({ kind: 'omnibox', group })
  }
}
async function paste(app: Desktop, actions: ConsoleActions) {
  const text = await Clipboard.readText()
  if (!text) {
    return
  }
  if (Array.from(text).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) {
    app.open({
      kind: 'confirm',
      title: tr('Paste into terminal?'),
      description: text,
      action: tr('Paste'),
      run: async () => actions.insert(text)
    })
  } else {
    actions.insert(text)
  }
}
type Targets = {
  group: string
  tab: Tab
  leaf: string
  active: ConsoleActions | undefined
  rename: () => void
  quick: () => void
  close: () => void
  split: (side: 'horizontal' | 'vertical') => void
}
export function terminalActions(
  app: Desktop,
  { group, tab, leaf, active, rename, quick, close, split }: Targets
) {
  const panes = tab.terminal?.panes ?? []
  function cycle(delta: number) {
    const index = panes.findIndex((p) => p.leafId === leaf)
    const next = panes[(index + delta + panes.length) % panes.length]
    if (next) {
      app.dock.focus(group, tab.id, app.workspace(), next.leafId)
    }
  }
  const slot = panes.find((p) => p.leafId === leaf)
  const handlers: Handlers = {
    'terminal.setTitle': rename,
    'terminal.clearPaneTitle': () =>
      app.command('renamePane', { tabId: tab.id, leafId: leaf, title: null }),
    'terminal.copySessionId': () => {
      const id = slot?.ptyId
      if (id) {
        app.run(Clipboard.writeText(id))
      }
    },
    'terminal.equalizePaneSizes': () => app.command('equalizePanes', { tabId: tab.id }),
    'terminal.focusNextPane': () => cycle(1),
    'terminal.focusPreviousPane': () => cycle(-1),
    'terminal.expandPane': () => app.dock.expanded.update((id) => (id === tab.id ? '' : tab.id)),
    'tab.openQuickCommandsMenu': quick
  }
  if (active && app.shortcuts.modified('terminal.paste')) {
    handlers['terminal.paste'] = () => app.run(paste(app, active))
  }
  if (app.terminalShortcuts()) {
    handlers['terminal.splitRight'] = () => split('vertical')
    handlers['terminal.splitDown'] = () => split('horizontal')
    handlers['terminal.toggleNativeChat'] = () => switchConversation(app, group)
    if (panes.length > 1 || app.shortcuts.modified('terminal.closePane')) {
      handlers['terminal.closePane'] = close
    }
  }
  return bind(app, handlers)
}
