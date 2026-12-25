import { isKeybindingActionId } from '../../../src/shared/keybindings/definitions'
import { keymap, platform } from 'nsh'
import type { Desktop } from '../shell/desktop'
import type { ActionId } from './registry'

export type Handlers = Partial<Record<ActionId, () => void>>
type Handler = () => void
export function physical(value: string) {
  const mod = platform.os === 'macos' ? 'cmd' : 'ctrl'
  return value.replace(/^mod\+/, `${mod}+`)
}

// Register and remove whole scopes together, including GTK's unshifted Ctrl-letter path.
// A mounted pane's local command wins over a global command with the same chord.
export function bind(
  app: Desktop,
  handlers: Handlers,
  extra: Record<string, Handler> = {},
  editing = true
) {
  const shortcuts = app.shortcuts
  if (shortcuts.recording() || app.surface() || app.naming() || app.busy()) {
    return
  }
  const keys = new Map<string, Handler>()
  for (const id of Object.keys(handlers).filter(isKeybindingActionId)) {
    const handler = handlers[id]
    if (handler) {
      for (const key of shortcuts.keys(id)) {
        keys.set(physical(key), handler)
      }
    }
  }
  for (const [key, handler] of Object.entries(extra)) {
    const value = physical(key)
    if (!keys.has(value) && !shortcuts.claimed().has(value)) {
      keys.set(value, handler)
    }
  }
  const off: (() => void)[] = []
  for (const [key, handler] of keys) {
    const execute = () => {
      if (!app.surface() && !app.naming() && !app.busy() && !shortcuts.recording()) {
        handler()
      }
    }
    try {
      const command = /^(?:cmd|ctrl)\+/.test(key) && !/^(?:cmd|ctrl)\+(shift\+)?[acvxyz]$/.test(key)
      off.push(keymap.bind(key, execute, editing || command ? { when: 'always' } : {}))
      const slot = shortcuts.controls.get(key) ?? new Set<Handler>()
      slot.add(execute)
      shortcuts.controls.set(key, slot)
      off.push(() => {
        slot.delete(execute)
        if (!slot.size) {
          shortcuts.controls.delete(key)
        }
      })
    } catch {
      // A profile authored on another platform may contain a native reserved shortcut.
    }
  }
  return () => off.forEach((cancel) => cancel())
}
export function terminalShortcut(app: Desktop, data: string) {
  if (
    platform.os !== 'linux' ||
    data.length !== 1 ||
    !app.terminalShortcuts() ||
    app.surface() ||
    app.naming() ||
    app.busy()
  ) {
    return false
  }
  const code = data.charCodeAt(0)
  if (code < 1 || code > 26 || code === 9 || code === 13) {
    return false
  }
  const match = app.shortcuts.controls.get(`ctrl+${String.fromCharCode(code + 96)}`)
  const selected = match && [...match].at(-1)
  if (!selected) {
    return false
  }
  selected()
  return true
}
export function availableExtra(app: Desktop, key: string) {
  return app.shortcuts.claimed().has(physical(key)) ? undefined : key
}

export function jumpBinding(app: Desktop) {
  return !app.shortcuts.modified('worktree.palette') && availableExtra(app, 'mod+j')
    ? 'Mod+J'
    : app.shortcuts.bindings('worktree.palette')[0]
}

export function primary(app: Desktop, id: ActionId) {
  const key = app.shortcuts.keys(id)[0]
  if (key) {
    try {
      keymap.label(key)
      return key
    } catch {
      return undefined
    }
  }
}
