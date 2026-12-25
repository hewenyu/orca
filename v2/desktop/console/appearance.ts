import { computed, colorScheme, effect } from 'nsh'
import { matchTerminalTheme } from '../ui/app-theme'
import type { Desktop } from '../shell/desktop'
import {
  terminalViewColorQueryReplyColors,
  type TerminalViewAttributes
} from '../../../src/shared/terminal/protocol/queries/terminal-view-attributes'
import { channels, terminalSelection, terminalColors } from './terminal-colors'

export function terminalAppearance(app: Desktop) {
  const { device } = app.prefs
  const name = computed(() => {
    const light =
      colorScheme() === 'light' && app.settings.checked('terminalUseSeparateLightTheme', true)
    return terminalSelection(
      app.settings.text(light ? 'terminalThemeLight' : 'terminalThemeDark'),
      light
    )
  })
  const contrast = computed(() => {
    switch (device.choice('terminalContrast')) {
      case 'off':
        return 1
      case 'custom':
        return device.size('terminalMinimum') / 10
      default:
        return undefined
    }
  })
  const bright = computed(() => device.flag('boldBright'))
  return computed(() => terminalColors(name(), contrast(), bright()))
}

export function publishTerminalAppearance(app: Desktop) {
  const colors = terminalAppearance(app)
  matchTerminalTheme(app, colors)
  effect(() => {
    if (!app.settings.ready()) {
      return
    }
    const look = colors()
    const attributes: TerminalViewAttributes = {
      foreground: channels(look.foreground),
      background: channels(look.background),
      cursor: channels(look.cursor),
      ansi: look.ansi,
      colorSchemeMode: colorScheme(),
      cursorStyle: 'block',
      cursorBlink: false
    }
    app.run(
      app.client.call('terminal.setViewerColors', {
        colors: terminalViewColorQueryReplyColors(attributes),
        attributes
      })
    )
  })
}
