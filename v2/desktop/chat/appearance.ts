import { computed, context, token, type Accessor } from 'nsh'
import {
  hexToRgb,
  mix,
  rgbaToHex,
  readableOn,
  luminance
} from '../../../src/shared/color/rgba-contrast'
import {
  nativeChatContrastMix,
  resolveNativeChatAppearanceSettings
} from '../../../src/shared/native-chat/settings/native-chat-appearance-settings'
import type { TerminalColors } from '../console/terminal-colors'
import { terminalAppearance } from '../console/appearance'
import type { Desktop } from '../shell/desktop'
import { Geist, type Ink } from '../ui/controls'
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
  const background = match && terminal ? terminal.background : token('chat-canvas')
  const surface = hexToRgb(background)
  const base = hexToRgb(match && terminal ? terminal.foreground : token('foreground'))
  const light = luminance(surface) > 0.18
  const raised = (percent: number) => rgbaToHex(mix(base, surface, percent))
  const inset = raised(light ? 2 : 3.5)
  const user = raised(light ? 4 : 7)
  const composer = match ? raised(5) : token('chat-composer')
  const surfaces = [surface, hexToRgb(user), hexToRgb(composer), hexToRgb(inset)]
  const ink = readableOn(
    mix(base, surface, match ? 100 : nativeChatContrastMix(prefs.contrast, light)),
    surfaces,
    light,
    4.5
  )
  const color = rgbaToHex(ink)
  const muted = rgbaToHex(readableOn(mix(ink, surface, 76), surfaces, light, 4.5))
  const colors = new Map<Ink, string>([
    ['foreground', color],
    ['muted-foreground', muted],
    ['subtle', muted]
  ])
  for (const role of [
    'destructive',
    'focus',
    'notice',
    'positive',
    'diff-added',
    'diff-removed'
  ] as const) {
    colors.set(role, rgbaToHex(readableOn(hexToRgb(token(role)), surfaces, light, 4.5)))
  }
  const warning = rgbaToHex(mix(hexToRgb(token('notice')), surface, 7))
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
    colors,
    warning,
    inset,
    inline: raised(light ? 4 : 6),
    inlineBorder: raised(light ? 9 : 13),
    user,
    userBorder: raised(light ? 7 : 13),
    composer,
    composerBorder: match ? raised(16) : token('chat-composer-border'),
    background,
    width,
    match: !!match
  }
}
export const trustedAppearance = () => face()
export const ChatAppearance = context<Accessor<ReturnType<typeof face>>>(trustedAppearance)

export function chatAppearance(app: Desktop) {
  const terminal = terminalAppearance(app)
  return computed(() => face(app, terminal()))
}
