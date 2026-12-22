import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isOrcaSilencedByFocus } from './notification-focus-state'

const { readPriorityOnlyProfile } = vi.hoisted(() => ({
  readPriorityOnlyProfile: vi.fn<() => number[]>()
}))

vi.mock('electron', () => ({ app: { isPackaged: true } }))
// Priority only, as @orca/windows-notifications reports it.
vi.mock('node:module', () => ({ createRequire: () => () => ({ getFocusAssistState: () => 1 }) }))
vi.mock('../windows/windows-native-registry', () => ({
  loadWindowsNativeRegistry: () => ({
    HK: { CU: 0x80000001, LM: 0x80000002 },
    getRegistryKey: () => ({ Data: { name: 'Data', type: 3, value: readPriorityOnlyProfile() } })
  })
}))

// Windows 11 25H2 QuietHours registry format with Yueban’s AUMID.
const LISTS_YUEBAN =
  '43 42 01 00 0A 02 01 00 2A 06 FB 8A 91 D9 06 2A 2B 0E 38 43 42 01 00 C2 0A 01 CD 14 06 02 05 ' +
  '00 01 01 01 02 01 03 01 04 00 CC 28 12 01 0E 64 00 65 00 76 00 2E 00 79 00 75 00 65 00 62 00 61 00 6E 00 2E 00 69 00 64 00 65 00 00 00 00 00'
const LISTS_NO_APPS =
  '43 42 01 00 0A 02 01 00 2A 06 AC 8B 91 D9 06 2A 2B 0E 17 43 42 01 00 C2 0A 01 CD 14 06 02 05 ' +
  '00 01 01 01 02 01 03 01 04 00 00 00 00 00'

const bytes = (hex: string): number[] => hex.split(' ').map((byte) => Number.parseInt(byte, 16))

describe('Windows Focus Assist Priority only', () => {
  const platform = process.platform
  beforeAll(() => Object.defineProperty(process, 'platform', { value: 'win32' }))
  afterAll(() => Object.defineProperty(process, 'platform', { value: platform }))

  it('lets the sound play when the priority list names Yueban IDE', async () => {
    readPriorityOnlyProfile.mockReturnValue(bytes(LISTS_YUEBAN))
    await expect(isOrcaSilencedByFocus()).resolves.toBe(false)
  })

  it('keeps the sound muted when the priority list omits Yueban IDE', async () => {
    readPriorityOnlyProfile.mockReturnValue(bytes(LISTS_NO_APPS))
    await expect(isOrcaSilencedByFocus()).resolves.toBe(true)
  })

  it('keeps the sound muted when the priority list cannot be read', async () => {
    readPriorityOnlyProfile.mockImplementation(() => {
      throw new Error('RegOpenKeyExW failed with status 5')
    })
    await expect(isOrcaSilencedByFocus()).resolves.toBe(true)
  })
})
