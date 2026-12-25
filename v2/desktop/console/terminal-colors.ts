import { hexToRgb, readableOn, rgbaToHex } from '../../../src/shared/color/rgba-contrast'
import type { TerminalViewRgb } from '../../../src/shared/terminal/protocol/queries/terminal-view-attributes'
import { ansiPalette, terminalContrast } from './terminal-contrast'
import { TERMINAL_THEME_CATALOG } from '../../../src/shared/terminal-themes/terminal-theme-catalog'
import {
  DEFAULT_TERMINAL_THEME_DARK,
  DEFAULT_TERMINAL_THEME_LIGHT
} from '../../../src/shared/terminal-themes/terminal-theme-defaults'
import { isTerminalBackgroundLight } from '../../../src/shared/terminal-themes/terminal-title-contrast'
import { resolveTerminalMinimumContrastRatio } from '../../../src/shared/terminal-themes/terminal-contrast-correction'

const indexes = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite'
] as const
export const terminalNames = Object.keys(TERMINAL_THEME_CATALOG)

export function terminalSelection(name: string, light: boolean) {
  return Object.hasOwn(TERMINAL_THEME_CATALOG, name)
    ? name
    : light
      ? DEFAULT_TERMINAL_THEME_LIGHT
      : DEFAULT_TERMINAL_THEME_DARK
}

export function channels(color: string): TerminalViewRgb {
  const [r, g, b] = hexToRgb(color)
  return [r, g, b]
}
function rgb(color: string) {
  return channels(color).join(';')
}

export function terminalColors(name: string, contrast: number | undefined, bright: boolean) {
  const palette = TERMINAL_THEME_CATALOG[terminalSelection(name, false)]
  const background = palette.background ?? '#282c34'
  const surface = hexToRgb(background)
  const light = isTerminalBackgroundLight(background)
  const minimum = resolveTerminalMinimumContrastRatio(
    background,
    light ? 'light' : 'dark',
    contrast
  )
  const legible = (color: string) =>
    minimum <= 1 ? color : rgbaToHex(readableOn(hexToRgb(color), [surface], light, minimum))
  const foreground = legible(palette.foreground ?? (light ? '#161616' : '#ffffff'))
  const colors = indexes.map((key) => palette[key] ?? foreground)
  const palette256 = ansiPalette(colors.map(channels))
  return {
    ansi: palette256,
    correct: terminalContrast(minimum, surface, palette256),
    background,
    foreground,
    cursor: legible(palette.cursor ?? foreground),
    light,
    bright,
    normal: `38;2;${rgb(foreground)}`,
    ink: colors.map((color) => `38;2;${rgb(color)}`),
    fill: colors.map((color) => `48;2;${rgb(color)}`)
  }
}
export type TerminalColors = ReturnType<typeof terminalColors>
