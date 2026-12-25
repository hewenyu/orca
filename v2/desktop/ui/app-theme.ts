import { cleanup, colorScheme, computed, effect, setTheme } from 'nsh'
import {
  contrastRatio,
  hexToRgb,
  mix,
  readableOn,
  rgbaToHex,
  type Rgba
} from '../../../src/shared/color/rgba-contrast'
import type { TerminalColors } from '../console/terminal-colors'
import type { Desktop } from '../shell/desktop'
import config from '../nsh.json'

export const baseColors = config.theme.cssVars

export function terminalTheme(
  terminal: Pick<TerminalColors, 'light' | 'foreground' | 'background' | 'ansi'>
) {
  const { light, background } = terminal
  const palette = light ? baseColors.light : baseColors.dark
  const surface = hexToRgb(background)
  const text = hexToRgb(terminal.foreground)
  const minimum = 4.55
  const extreme: Rgba = light ? [0, 0, 0, 1] : [255, 255, 255, 1]
  const toward: Rgba =
    contrastRatio(extreme, mix(text, surface, 12)) >= minimum
      ? text
      : light
        ? [255, 255, 255, 1]
        : [0, 0, 0, 1]
  const tint = (percent: number) => mix(toward, surface, percent)
  const shades = [surface, tint(5), tint(7), tint(12)]
  const ink = (color: Rgba) => rgbaToHex(readableOn(color, shades, light, minimum))
  const foreground = ink(text)
  const muted = ink(mix(text, surface, 70))
  const overlay = (percent: number) => rgbaToHex(tint(percent))
  const accent = (index: number) => ink([...terminal.ansi[index], 1])
  const border = overlay(10)
  const raised = overlay(5)
  const selected = overlay(12)
  const focus = accent(4)
  return {
    ...palette,
    background,
    foreground,
    card: raised,
    'card-foreground': foreground,
    popover: raised,
    'popover-foreground': foreground,
    primary: foreground,
    'primary-foreground': background,
    secondary: overlay(7),
    'secondary-foreground': foreground,
    muted: overlay(7),
    'muted-foreground': muted,
    accent: selected,
    'accent-foreground': foreground,
    border,
    input: overlay(17),
    ring: focus,
    sidebar: background,
    'sidebar-foreground': foreground,
    'sidebar-accent': selected,
    'sidebar-accent-foreground': foreground,
    'sidebar-border': border,
    chrome: background,
    panel: raised,
    'worktree-sidebar': background,
    'worktree-sidebar-accent': selected,
    'worktree-sidebar-border': overlay(18),
    'tab-active-base': background,
    'tab-selected': selected,
    'tab-soft': overlay(7),
    'editor-surface': background,
    'chat-canvas': background,
    'chat-composer': raised,
    'chat-composer-border': overlay(16),
    'notice-surface': raised,
    'notice-border': overlay(18),
    pill: selected,
    badge: selected,
    'badge-foreground': foreground,
    subtle: muted,
    seam: overlay(20),
    focus,
    positive: accent(2),
    notice: accent(3)
  }
}

export function matchTerminalTheme(app: Desktop, colors: () => TerminalColors) {
  const mode = computed(() => colorScheme())
  const enabled = computed(
    () =>
      app.settings.ready() &&
      app.prefs.device.choice(mode() === 'dark' ? 'appThemeDark' : 'appThemeLight') === 'terminal'
  )
  let applied = false
  function reset() {
    if (applied) {
      setTheme(null)
      applied = false
    }
  }
  effect(() => {
    if (!enabled()) {
      reset()
      return
    }
    setTheme({ cssVars: { ...baseColors, [mode()]: terminalTheme(colors()) } })
    applied = true
  })
  cleanup(reset)
}
