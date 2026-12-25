import { colorScheme, computed, token } from 'nsh'
import type { Desktop } from '../shell/desktop'
import { baseColors } from '../ui/app-theme'
import { readable, surfaceScheme, tint } from '../ui/surfaces'

export function editorAppearance(app: Desktop) {
  return computed(() => {
    const base = surfaceScheme()
    const choice = app.prefs.device.choice(
      base === 'light' ? 'editorThemeLight' : 'editorThemeDark'
    )
    const dark = (choice === 'follow' ? base : choice) === 'dark'
    const inverse = dark !== (colorScheme() === 'dark')
    const palette = dark ? baseColors.dark : baseColors.light
    const ink = (key: keyof typeof palette) => (choice === 'follow' ? token(key) : palette[key])
    const background = ink('editor-surface')
    const foreground = ink('foreground')
    const muted = readable(ink('muted-foreground'), background)
    const added = ink('diff-added')
    const removed = ink('diff-removed')
    const activeLine = tint(foreground, background, dark ? 6 : 4)
    const border = tint(foreground, background, 14)
    const inset = tint(foreground, background, dark ? 8 : 5)
    const quote = tint(foreground, background, dark ? 4 : 2)
    const link = readable(ink('focus'), background)
    const highlight = readable(ink('notice'), background)
    const content = { color: foreground, backgroundColor: background }
    const gutter = { backgroundColor: background }
    const lineNumber = { color: muted }
    const code = {
      content,
      gutter,
      lineNumber,
      activeLineNumber: { color: foreground },
      activeLine: { backgroundColor: activeLine },
      caret: { backgroundColor: foreground },
      selection: { backgroundColor: dark ? '#3b82f657' : '#3b82f634' },
      indentGuide: { backgroundColor: border }
    }
    const diff = {
      content,
      gutter,
      lineNumber,
      side: content,
      lineAdded: {
        backgroundColor: ink('diff-added-background')
      },
      lineDeleted: {
        backgroundColor: ink('diff-removed-background')
      },
      wordAdded: {
        backgroundColor: ink('diff-added-emphasis')
      },
      wordDeleted: {
        backgroundColor: ink('diff-removed-emphasis')
      },
      lineNumberAdded: {
        backgroundColor: ink('diff-added-gutter'),
        color: readable(added, background)
      },
      lineNumberDeleted: {
        backgroundColor: ink('diff-removed-gutter'),
        color: readable(removed, background)
      },
      indicatorAdded: { color: added },
      indicatorDeleted: { color: removed },
      filler: { backgroundColor: activeLine },
      separator: { backgroundColor: border }
    }
    return {
      inverse,
      background,
      foreground,
      muted,
      border,
      activeLine,
      added,
      removed,
      code,
      diff,
      inset,
      quote,
      link,
      highlight
    }
  })
}
