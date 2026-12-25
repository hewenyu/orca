import { computed, context, token, type Accessor } from 'nsh'
import {
  hexToRgb,
  mix,
  rgbaToHex,
  readableOn,
  luminance
} from '../../../src/shared/color/rgba-contrast'
import { resolveNativeChatAppearanceSettings } from '../../../src/shared/native-chat/settings/native-chat-appearance-settings'
import type { TerminalColors } from '../console/terminal-colors'
import { terminalAppearance } from '../console/appearance'
import type { Desktop } from '../shell/desktop'
import { Geist } from '../ui/controls'
import { uiFamily, uiScale } from '../settings/device'

function family(name: string) {
  if (name === 'Default') {
    return uiFamily() || Geist
  }
  if (name === 'System') {
    return 'system-ui'
  }
  return name === 'Geist' ? Geist : name
}

function face(app?: Desktop, terminal?: TerminalColors) {
  const device = app?.prefs.device
  const prefs = resolveNativeChatAppearanceSettings({
    fontFamily: device?.choice('chatFont'),
    fontSize: device?.size('chatSize'),
    codeFontSize: device?.size('chatCode'),
    lineHeight: device ? device.size('chatLine') / 10 : undefined,
    contrast: device?.size('chatContrast'),
    width: device?.choice('chatWidth'),
    matchTerminalInterface: device?.flag('chatMatchTerminal')
  })
  const match = prefs.matchTerminalInterface && terminal && device
  const fontFamily = family(match ? match.choice('terminalFont') : prefs.fontFamily || 'Default')
  const fontSize = match ? match.size('terminalSize') : Math.round(prefs.fontSize * uiScale())
  const lineHeight = match
    ? fontSize + match.size('terminalLeading')
    : Math.round(fontSize * prefs.lineHeight)
  const codeSize = match ? fontSize : Math.round(prefs.codeFontSize * uiScale())
  const codeLine = match ? lineHeight : Math.round(codeSize * 1.5)
  const background = match && terminal ? terminal.background : token('background')
  const surface = hexToRgb(background)
  const base = hexToRgb(match && terminal ? terminal.foreground : token('foreground'))
  const ink = readableOn(
    mix(base, surface, prefs.contrast),
    [surface],
    luminance(surface) > 0.18,
    3
  )
  const color = rgbaToHex(ink)
  const muted = rgbaToHex(mix(ink, surface, 76))
  const inset = match ? rgbaToHex(mix(ink, surface, 7)) : token('muted')
  const width = prefs.width === 'full' ? undefined : prefs.width === 'wide' ? 1008 : 772
  return {
    prose: { fontFamily, fontSize, lineHeight, color },
    code: {
      fontSize: codeSize,
      lineHeight: codeLine,
      color,
      fontFamily: match ? fontFamily : 'Monospace'
    },
    muted,
    inset,
    background,
    width,
    match: !!match
  }
}
export const ChatAppearance = context<Accessor<ReturnType<typeof face>>>(() => face())

export function chatAppearance(app: Desktop) {
  const terminal = terminalAppearance(app)
  return computed(() => face(app, terminal()))
}
