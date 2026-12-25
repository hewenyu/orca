import { keymap, platform } from 'nsh'
import { keystroke } from './registry'

// GTK delivers some accelerators straight to the focused input. Mount these bindings only
// for the duration of recording and leave the platform's reserved chords alone.
export function recordShortcut(set: (binding: string) => void, cancel: () => void) {
  const off = [keymap.bind('escape', cancel, { when: 'always' })]
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']
  const keys = [
    ...letters,
    'Space',
    'Enter',
    'Backspace',
    'Tab',
    'Delete',
    'Insert',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'BracketLeft',
    'BracketRight',
    'Equal',
    'Minus',
    'Comma',
    'Period',
    'Slash',
    'Backslash',
    'Quote',
    'Backquote',
    'Semicolon',
    ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`)
  ]
  const modifiers = ['Mod', 'Alt', 'Shift']
  if (platform.os === 'macos') {
    modifiers.push('Ctrl')
  }
  for (let mask = 0; mask < 2 ** modifiers.length; mask++) {
    const prefix = modifiers.filter((_, i) => mask & (1 << i))
    for (const key of keys) {
      if (!mask && letters.includes(key)) {
        continue
      }
      const value = [...prefix, key].join('+')
      try {
        off.push(
          keymap.bind(keystroke(value), () => set(value), { when: 'always', forFocus: true })
        )
      } catch {
        // System-reserved keys cannot be registered.
      }
    }
  }
  return () => off.forEach((stop) => stop())
}
