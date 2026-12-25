import { reduceEffects } from '../settings/device'
import { token } from 'nsh'
import {
  hexToRgb,
  mix,
  rgbaToHex,
  luminance,
  readableOn
} from '../../../src/shared/color/rgba-contrast'

export function surfaceScheme(background = token('background')) {
  return luminance(hexToRgb(background)) > 0.179 ? 'light' : 'dark'
}

export function tint(ink: string, surface: string, percent: number) {
  return rgbaToHex(mix(hexToRgb(ink), hexToRgb(surface), percent))
}

export function readable(ink: string, background: string, minimum = 4.5) {
  const surface = hexToRgb(background)
  return rgbaToHex(readableOn(hexToRgb(ink), [surface], luminance(surface) > 0.179, minimum))
}

export const elevation = {
  embedded: '0 1px 2px #0000000d',
  get floating() {
    return reduceEffects() ? 'none' : '0 10px 24px #0000002e'
  },
  notice: () =>
    reduceEffects()
      ? 'none'
      : surfaceScheme() === 'dark'
        ? '0 18px 48px -8px #000000b3, 0 4px 12px #00000059, inset 0 1px 0 #ffffff14'
        : '0 16px 40px -8px #00000047, 0 3px 8px #0000001f'
}

export function selection(active: boolean) {
  return {
    borderWidth: 1,
    borderColor: active ? token('ring') : 'transparent',
    backgroundColor: active ? token('selected') : 'transparent'
  }
}
