import {
  contrastRatio,
  luminance,
  readableOn,
  type Rgba
} from '../../../src/shared/color/rgba-contrast'
import type { TerminalViewRgb } from '../../../src/shared/terminal/protocol/queries/terminal-view-attributes'

export function ansiPalette(first: TerminalViewRgb[]) {
  const colors = first.slice()
  const levels = [0, 95, 135, 175, 215, 255]
  for (const red of levels) {
    for (const green of levels) {
      for (const blue of levels) {
        colors.push([red, green, blue])
      }
    }
  }
  for (let level = 8; level <= 238; level += 10) {
    colors.push([level, level, level])
  }
  return colors
}

function unpack(sgr: string, colors: TerminalViewRgb[]): Rgba | undefined {
  const [, mode, ...parts] = sgr.split(/[;:]/u).map(Number)
  if (mode === 5 && parts.length === 1) {
    const color = colors[parts[0]]
    return color ? [...color, 1] : undefined
  }
  if (mode === 2 && (parts.length === 3 || parts.length === 4)) {
    const channels = parts.slice(-3)
    if (channels.every((c) => Number.isInteger(c) && c >= 0 && c <= 255)) {
      return [channels[0], channels[1], channels[2], 1]
    }
  }
  return undefined
}

export function terminalContrast(
  minimum: number,
  defaultBackground: Rgba,
  palette: TerminalViewRgb[]
) {
  const cache = new Map<string, string>()
  return (ink: string, fill: string) => {
    if (minimum <= 1) {
      return ink
    }
    const key = `${ink}/${fill}`
    const hit = cache.get(key)
    if (hit) {
      return hit
    }
    const foreground = unpack(ink, palette)
    const background = fill ? unpack(fill, palette) : defaultBackground
    let result = ink
    if (foreground && background && contrastRatio(foreground, background) < minimum) {
      const light = luminance(background) > 0.179
      const adjusted = readableOn(foreground, [background], light, minimum)
      result = `38;2;${adjusted.slice(0, 3).map(Math.round).join(';')}`
    }
    if (cache.size >= 512) {
      cache.clear()
    }
    cache.set(key, result)
    return result
  }
}
