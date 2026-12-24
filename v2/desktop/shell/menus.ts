import { cleanup, keymap, effect, platform, signal } from 'nsh'
import { Menu, type MenuItem } from 'nsh/desktop'
import { requestCloseTab } from '../editor/buffers'
import type { Desktop } from './desktop'
import type { Panel, RailItem } from './preferences'

export function switchPanel(app: Desktop, item: Panel) {
  app.prefs.right.set(true)
  app.prefs.panel.set(item)
  if (item === 'ports') {
    app.run(app.loadPorts())
  }
}
export function newWorkspace(app: Desktop) {
  const project = app.catalog.project() ?? app.catalog.projects()[0]
  app.open(project ? { kind: 'tree', project } : { kind: 'add' })
}
export const railNames: Record<RailItem, string> = {
  workspaces: 'Workspaces',
  activity: 'Activity',
  skills: 'Skills',
  mobile: 'Mobile',
  settings: 'Settings'
}
export const railItems: RailItem[] = ['workspaces', 'activity', 'skills', 'mobile', 'settings']

export function railMenu(app: Desktop): MenuItem[] {
  const prefs = app.prefs
  return [
    ...railItems.map((item) => ({ label: railNames[item], onSelect: () => app.show(item) })),
    { type: 'separator' },
    {
      label: 'Customize rail',
      submenu: railItems.map((item) => ({
        label: railNames[item],
        checked: prefs.pins().includes(item),
        onSelect: () =>
          prefs.pins.update((ids) =>
            ids.includes(item) ? ids.filter((id) => id !== item) : [...ids, item]
          )
      }))
    },
    {
      label: prefs.rail() ? 'Hide rail' : 'Keep rail open',
      onSelect: () => prefs.rail.update((v) => !v)
    }
  ]
}

export function applicationMenu(app: Desktop): MenuItem[] {
  const { dock, prefs } = app
  const open = app.open
  const noWorkspace = !app.catalog.active()
  return [
    {
      label: 'File',
      submenu: [
        { label: 'Add project…', shortcut: 'mod+shift+o', onSelect: () => open({ kind: 'add' }) },
        { label: 'New workspace…', shortcut: 'mod+shift+n', onSelect: () => newWorkspace(app) },
        {
          label: 'New terminal',
          shortcut: 'mod+t',
          disabled: noWorkspace,
          onSelect: () => app.run(dock.newTerminal())
        },
        {
          label: 'Quick Open…',
          shortcut: 'mod+p',
          disabled: noWorkspace,
          onSelect: () => open({ kind: 'quick' })
        },
        { type: 'separator' },
        {
          label: 'Close tab',
          shortcut: 'mod+w',
          disabled: !dock.tab(dock.group()),
          onSelect: () => {
            const tab = dock.tab(dock.group())
            if (tab) {
              requestCloseTab(app, tab.id)
            }
          }
        },
        { label: 'Quit Sunshine', role: 'quit' }
      ]
    },
    {
      label: 'Edit',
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
      label: 'View',
      submenu: [
        {
          label: 'Toggle sidebar',
          shortcut: 'mod+b',
          onSelect: () => prefs.left.update((v) => !v)
        },
        {
          label: 'Toggle right sidebar',
          shortcut: 'mod+alt+b',
          onSelect: () => prefs.right.update((v) => !v)
        },
        { label: 'Explorer', shortcut: 'mod+shift+e', onSelect: () => switchPanel(app, 'files') },
        {
          label: 'Source Control',
          shortcut: 'mod+shift+g',
          disabled: !app.git(),
          onSelect: () => switchPanel(app, 'source')
        },
        { label: 'App rail', checked: prefs.rail(), onSelect: () => prefs.rail.update((v) => !v) },
        { type: 'separator' },
        ...railItems.map((item) => ({ label: railNames[item], onSelect: () => app.show(item) })),
        { type: 'separator' },
        {
          label: 'Appearance',
          submenu: [
            {
              label: 'System',
              checked: prefs.appearance() === 'system',
              onSelect: () => prefs.appearance.set('system')
            },
            {
              label: 'Light',
              checked: prefs.appearance() === 'light',
              onSelect: () => prefs.appearance.set('light')
            },
            {
              label: 'Dark',
              checked: prefs.appearance() === 'dark',
              onSelect: () => prefs.appearance.set('dark')
            }
          ]
        },
        { role: 'toggleFullScreen' }
      ]
    },
    {
      label: 'Go',
      submenu: [
        {
          label: 'Back',
          shortcut: 'alt+left',
          disabled: app.catalog.target(-1) === -1,
          onSelect: () => app.navigate(-1)
        },
        {
          label: 'Forward',
          shortcut: 'alt+right',
          disabled: app.catalog.target(1) === -1,
          onSelect: () => app.navigate(1)
        },
        { label: 'Jump to workspace…', shortcut: 'mod+j', onSelect: () => open({ kind: 'jump' }) },
        {
          label: 'Search in files…',
          shortcut: 'mod+shift+f',
          disabled: noWorkspace,
          onSelect: app.search
        }
      ]
    },
    {
      label: 'Window',
      submenu: [
        {
          label: 'Split right',
          shortcut: 'mod+shift+right',
          disabled: noWorkspace,
          onSelect: () => app.run(dock.newTerminal(dock.group(), 'right'))
        },
        {
          label: 'Split down',
          shortcut: 'mod+shift+down',
          disabled: noWorkspace,
          onSelect: () => app.run(dock.newTerminal(dock.group(), 'down'))
        },
        { type: 'separator' },
        { label: 'Resource usage', onSelect: () => open({ kind: 'resource' }) },
        { label: 'Ports', onSelect: () => switchPanel(app, 'ports') },
        { label: 'Floating workspace', onSelect: () => open({ kind: 'floating' }) },
        { label: 'Workspace cleanup', onSelect: () => open({ kind: 'cleanup' }) },
        { label: 'Privacy & security', onSelect: () => open({ kind: 'security' }) }
      ]
    }
  ]
}
// GTK Terminal delivers unshifted Ctrl letters exclusively through onData.
export function terminalShortcut(app: Desktop, data: string) {
  if (
    platform.os !== 'linux' ||
    data.length !== 1 ||
    !app.terminalShortcuts() ||
    app.surface() ||
    app.busy()
  ) {
    return false
  }
  const letter = String.fromCharCode(96 + data.charCodeAt(0))
  if (!['b', 'j', 'k', 'p', 't', 'w'].includes(letter)) {
    return false
  }
  const binding = `mod+${letter === 'k' ? 'j' : letter}`
  for (const menu of applicationMenu(app)) {
    if ('submenu' in menu) {
      for (const item of menu.submenu ?? []) {
        if (
          item &&
          'shortcut' in item &&
          item.shortcut === binding &&
          !item.disabled &&
          item.onSelect
        ) {
          item.onSelect()
          return true
        }
      }
    }
  }
  return false
}
export function installMenus(app: Desktop) {
  const showBar = signal(platform.os !== 'linux')
  Menu.setMenuBar('autoHide')
  effect(() => {
    const menu = applicationMenu(app)
    if (showBar()) {
      Menu.setApplicationMenu(menu)
      return () => Menu.setApplicationMenu(null)
    }
    const bindings: (() => void)[] = []
    for (const group of menu) {
      if (!('submenu' in group)) {
        continue
      }
      for (const item of group.submenu ?? []) {
        if (!item || !('shortcut' in item) || !item.shortcut || !item.onSelect || item.disabled) {
          continue
        }
        bindings.push(
          keymap.bind(
            item.shortcut,
            () => {
              if (!app.busy() && !app.surface()) {
                item.onSelect?.()
              }
            },
            { when: 'always' }
          )
        )
      }
    }
    return () => bindings.forEach((cancel) => cancel())
  })
  if (platform.os === 'linux') {
    cleanup(
      keymap.bind(
        'mod+shift+j',
        () => {
          if (!app.surface() && !app.busy()) {
            app.open({ kind: 'jump' })
          }
        },
        { when: 'always' }
      )
    )
    cleanup(keymap.bind('f10', () => showBar.update((v) => !v), { when: 'always' }))
  }
  cleanup(
    keymap.bind(
      'mod+k',
      () => {
        if (!app.busy() && !app.surface()) {
          app.open({ kind: 'jump' })
        }
      },
      { when: 'always' }
    )
  )
  const off = keymap.bind(
    'escape',
    () => {
      if (app.surface() && !app.busy()) {
        app.surface.set(null)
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
