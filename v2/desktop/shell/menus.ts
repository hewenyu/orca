import { cleanup, keymap, effect, platform, signal } from 'nsh'
import { Menu, type MenuItem } from 'nsh/desktop'
import { availableExtra, jumpBinding, primary } from '../shortcuts/dispatch'
import { keystroke } from '../shortcuts/registry'
import { globalShortcuts } from '../shortcuts/global'
import { tr } from '../i18n/language'
import { requestCloseTab } from '../panes/close'
import type { Desktop } from './desktop'
import { railItems, railNames } from './rail-menu'
export { railItems, railNames, railMenu } from './rail-menu'
import type { Panel } from './preferences'

export function switchPanel(app: Desktop, item: Panel) {
  app.prefs.right.set(true)
  app.prefs.panel.set(item)
}
export function newWorkspace(app: Desktop) {
  const project = app.catalog.project() ?? app.catalog.projects().find((p) => p.path)
  app.open(project ? { kind: 'tree', project } : { kind: 'add' })
}
export function applicationMenu(app: Desktop): MenuItem[] {
  const { dock, prefs } = app
  const open = app.open
  const noWorkspace = !app.catalog.active()
  return [
    {
      label: tr('File'),
      submenu: [
        { label: tr('Add project…'), onSelect: () => open({ kind: 'add' }) },
        {
          label: tr('New workspace…'),
          shortcut: primary(app, 'workspace.create'),
          onSelect: () => newWorkspace(app)
        },
        {
          label: tr('New terminal'),
          shortcut: primary(app, 'tab.newTerminal'),
          disabled: noWorkspace,
          onSelect: () => app.run(dock.newTerminal())
        },
        {
          label: tr('Quick Open…'),
          shortcut: primary(app, 'worktree.quickOpen'),
          disabled: noWorkspace,
          onSelect: () => open({ kind: 'quick' })
        },
        { type: 'separator' },
        {
          label: tr('Next tab'),
          shortcut: primary(app, 'tab.previousRecent'),
          onSelect: () => dock.cycle(false, prefs.device.choice('tabOrder') === 'recent')
        },
        {
          label: tr('Previous tab'),
          shortcut: availableExtra(app, 'ctrl+shift+tab'),
          onSelect: () => dock.cycle(true, prefs.device.choice('tabOrder') === 'recent')
        },
        {
          label: tr('Close tab'),
          shortcut: primary(app, 'tab.close'),
          disabled: !dock.tab(dock.group()),
          onSelect: () => {
            const tab = dock.tab(dock.group())
            if (tab) {
              requestCloseTab(app, tab.id)
            }
          }
        },
        {
          label: tr('Settings'),
          shortcut: primary(app, 'app.settings'),
          onSelect: () => app.showSettings('general')
        },
        {
          label: tr('Keyboard shortcuts'),
          shortcut: availableExtra(app, 'mod+shift+,'),
          onSelect: () => app.showSettings('keyboard')
        },
        { label: tr('Quit Sunshine'), role: 'quit' }
      ]
    },
    {
      label: tr('Edit'),
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: tr('View'),
      submenu: [
        {
          label: tr('Toggle sidebar'),
          shortcut: primary(app, 'sidebar.left.toggle'),
          onSelect: app.toggleLeft
        },
        {
          label: tr('Toggle right sidebar'),
          shortcut: primary(app, 'sidebar.right.toggle'),
          onSelect: () => prefs.right.update((v) => !v)
        },
        { label: tr('Agent Session History'), onSelect: () => switchPanel(app, 'agents') },
        {
          label: tr('Explorer'),
          shortcut: primary(app, 'sidebar.explorer.toggle'),
          onSelect: () => switchPanel(app, 'files')
        },
        {
          label: tr('Source Control'),
          shortcut: primary(app, 'sidebar.sourceControl.toggle'),
          disabled: !app.git() && !app.catalog.folder(),
          onSelect: () => switchPanel(app, 'source')
        },
        {
          label: tr('Checks'),
          shortcut: primary(app, 'sidebar.checks.toggle'),
          disabled: !app.git() && !app.catalog.folder(),
          onSelect: () => switchPanel(app, 'checks')
        },
        {
          label: tr('Folder Worktrees'),
          disabled: !app.catalog.folder(),
          onSelect: () => switchPanel(app, 'folders')
        },
        {
          label: tr('App rail'),
          checked: prefs.rail(),
          onSelect: () => prefs.rail.update((v) => !v)
        },
        { type: 'separator' },
        ...railItems(app).map((item) => ({
          label: tr(railNames[item]),
          onSelect: () => app.show(item)
        })),
        { type: 'separator' },
        {
          label: tr('Appearance'),
          submenu: [
            {
              label: tr('System'),
              checked: prefs.appearance() === 'system',
              onSelect: () => prefs.appearance.set('system')
            },
            {
              label: tr('Light'),
              checked: prefs.appearance() === 'light',
              onSelect: () => prefs.appearance.set('light')
            },
            {
              label: tr('Dark'),
              checked: prefs.appearance() === 'dark',
              onSelect: () => prefs.appearance.set('dark')
            }
          ]
        },
        { role: 'toggleFullScreen' }
      ]
    },
    {
      label: tr('Go'),
      submenu: [
        {
          label: tr('Back'),
          shortcut: primary(app, 'worktree.history.back'),
          disabled: app.catalog.target(-1) === -1,
          onSelect: () => app.navigate(-1)
        },
        {
          label: tr('Forward'),
          shortcut: primary(app, 'worktree.history.forward'),
          disabled: app.catalog.target(1) === -1,
          onSelect: () => app.navigate(1)
        },
        {
          label: tr('Jump to workspace…'),
          shortcut: jumpBinding(app) ? keystroke(jumpBinding(app)) : undefined,
          onSelect: () => open({ kind: 'jump' })
        },
        {
          label: tr('Search in files…'),
          shortcut: primary(app, 'sidebar.search.toggle'),
          disabled: noWorkspace,
          onSelect: app.search
        }
      ]
    },
    {
      label: tr('Window'),
      submenu: [
        {
          label: tr('New empty group right'),
          disabled: noWorkspace,
          onSelect: () => app.run(dock.emptyGroup(dock.group(), 'right'))
        },
        {
          label: tr('New empty group down'),
          disabled: noWorkspace,
          onSelect: () => app.run(dock.emptyGroup(dock.group(), 'down'))
        },
        {
          label: tr('Split right'),
          shortcut: availableExtra(app, 'mod+shift+right'),
          disabled: noWorkspace,
          onSelect: () => app.run(dock.newTerminal(dock.group(), 'right'))
        },
        {
          label: tr('Split down'),
          shortcut: availableExtra(app, 'mod+shift+down'),
          disabled: noWorkspace,
          onSelect: () => app.run(dock.newTerminal(dock.group(), 'down'))
        },
        { type: 'separator' },
        { label: tr('Resource usage'), onSelect: () => open({ kind: 'resource' }) },
        {
          label: tr('Ports'),
          shortcut: primary(app, 'sidebar.ports.toggle'),
          onSelect: () => switchPanel(app, 'ports')
        },
        { label: tr('Floating workspace'), onSelect: () => open({ kind: 'floating' }) },
        { label: tr('Workspace cleanup'), onSelect: () => open({ kind: 'cleanup' }) },
        { label: tr('Privacy & security'), onSelect: () => open({ kind: 'security' }) }
      ]
    }
  ]
}
export function installMenus(app: Desktop) {
  const showBar = signal(platform.os !== 'linux')
  Menu.setMenuBar('autoHide')
  effect(() => globalShortcuts(app))
  effect(() => {
    if (showBar() && !app.shortcuts.recording()) {
      Menu.setApplicationMenu(applicationMenu(app))
      return () => Menu.setApplicationMenu(null)
    }
  })
  if (platform.os === 'linux') {
    cleanup(keymap.bind('f10', () => showBar.update((v) => !v), { when: 'always' }))
  }
  const off = keymap.bind(
    'escape',
    () => {
      if (app.surface() && !app.busy()) {
        app.surface.set(null)
      } else if (!app.surface() && app.section() === 'skills') {
        app.show('workspaces')
      } else if (!app.surface() && app.section() === 'settings') {
        if (app.route.search()) {
          app.route.search.set('')
        } else {
          app.show('workspaces')
        }
      } else if (!app.surface() && app.prefs.panel() === 'files' && app.prefs.right()) {
        app.filesSearch.set(false)
      }
    },
    { when: 'always' }
  )
  cleanup(() => {
    off()
    Menu.setApplicationMenu(null)
  })
}
