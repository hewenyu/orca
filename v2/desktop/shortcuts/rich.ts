import type { Desktop } from '../shell/desktop'
import { physical } from './dispatch'

// RichEditor takes hardware shortcuts before keymap. Its plugin uses ProseMirror key names.
const names: Record<string, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  space: 'Space',
  minus: '-',
  plus: '=',
  tab: 'Tab',
  enter: 'Enter',
  backspace: 'Backspace',
  delete: 'Delete',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End'
}
function richKey(value: string, mac: boolean) {
  const parts = value.split('+')
  const key = parts.pop() ?? ''
  const modifiers = parts.map((token) =>
    token === 'mod' || token === (mac ? 'cmd' : 'ctrl')
      ? 'Mod'
      : token === 'cmd'
        ? 'Meta'
        : token[0].toUpperCase() + token.slice(1)
  )
  return [...modifiers, names[key] ?? (/^f\d+$/.test(key) ? key.toUpperCase() : key)].join('-')
}
export function richBindings(app: Desktop) {
  const { shortcuts } = app
  const mapping = new Map<string, string>()
  const mac = shortcuts.os() === 'darwin'
  function add(key: string) {
    mapping.set(richKey(key, mac), physical(key))
  }
  for (const entry of shortcuts.definitions()) {
    if (!['global', 'editor', 'tabs'].includes(entry.scope)) {
      continue
    }
    for (const key of shortcuts.keys(entry.id)) {
      if (/^mod\+(?:shift\+)?[acvxyz]$/.test(key)) {
        continue
      }
      if (key === 'mod+b' && !shortcuts.modified(entry.id)) {
        continue
      }
      if (entry.id === 'tab.selectByIndex' || entry.id === 'workspace.selectByIndex') {
        for (let i = 1; i <= 9; i++) {
          add(key.replace(/1$/, String(i)))
        }
      } else {
        add(key)
      }
    }
  }
  if (!shortcuts.modified('worktree.palette')) {
    add('mod+j')
  }
  for (const key of ['mod+shift+,', 'mod+shift+right', 'mod+shift+down', 'ctrl+shift+tab']) {
    add(key)
  }
  return {
    keys: [...mapping.keys()],
    press: (key: string) => {
      if (app.surface() || app.documents.exiting()) {
        return
      }
      const value = mapping.get(key)
      const handlers = value && shortcuts.controls.get(value)
      if (handlers) {
        ;[...handlers].at(-1)?.()
      }
    }
  }
}
