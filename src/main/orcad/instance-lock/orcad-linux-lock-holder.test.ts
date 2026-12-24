import { expect, it } from 'vitest'
import { isExitedLinuxLockHolder } from './orcad-process-start-time'

it('reclaims only a fully exited Linux lock holder with a complete proc record', () => {
  const record = (state: string, threads = 1) => {
    const fields = Array<string>(50).fill('0')
    fields[0] = state
    fields[17] = String(threads)
    return `123 (main) thread) ${fields.join(' ')}\n`
  }
  expect(isExitedLinuxLockHolder(record('Z'), 123)).toBe(true)
  expect(isExitedLinuxLockHolder(record('Z', 2), 123)).toBe(false)
  expect(isExitedLinuxLockHolder(record('Z'), 124)).toBe(false)
  expect(isExitedLinuxLockHolder('123 (main) Z 1', 123)).toBe(false)
  expect(isExitedLinuxLockHolder(record('S'), 123)).toBe(false)
  expect(isExitedLinuxLockHolder(record('R'), 123)).toBe(false)
})
