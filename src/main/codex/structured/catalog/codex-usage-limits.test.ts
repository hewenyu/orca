import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { codexUsageLimitResetFromText } from './codex-usage-limits'

// Codex writes the time in its own local zone, which is this process's zone on the same host.
const NOW = new Date(2026, 10, 22, 14, 0).getTime()

function resetOf(message: string) {
  return codexUsageLimitResetFromText(message, NOW)
}

it("reads the reset Codex's error text names when no report gave one", () => {
  const plus =
    'You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 3:05 PM.'
  // The text drops seconds, so the reset is read as the end of the named minute.
  expect(resetOf(plus)).toBe(new Date(2026, 10, 22, 15, 6).getTime())
  expect(resetOf('You’ve hit your usage limit. Try again at Nov 23rd, 2026 12:30 AM.')).toBe(
    new Date(2026, 10, 23, 0, 31).getTime()
  )
  expect(resetOf('You’ve hit your usage limit. Try again at Dec 1st, 2026 11:00 PM.')).toBe(
    new Date(2026, 11, 1, 23, 1).getTime()
  )
})

it('never guesses a reset the text does not name exactly', () => {
  for (const message of [
    'You’ve hit your usage limit. Try again later.',
    'You’ve hit your usage limit. Try again at Feb 30th, 2027 3:05 PM.',
    'You’ve hit your usage limit. Try again at 13:05 PM.',
    // Earlier today: not a reset still to come.
    'You’ve hit your usage limit. Try again at 9:15 AM.'
  ]) {
    expect(resetOf(message)).toBeUndefined()
  }
})

it('chooses a repeated reset minute at failure time and keeps it bound during replay', () => {
  const parser = new URL('./codex-usage-limits.ts', import.meta.url).href
  const output = execFileSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
        import { codexUsageLimitResetFromText } from ${JSON.stringify(parser)}
        const first = Date.parse('2026-11-01T05:30:30Z')
        const between = Date.parse('2026-11-01T05:45Z')
        const gap = Date.parse('2026-03-08T07:30Z')
        const text = 'Try again at 1:30 AM.'
        console.log(JSON.stringify({
          repeated: codexUsageLimitResetFromText(text, between) ?? null,
          first: codexUsageLimitResetFromText(text, first) ?? null,
          replay: codexUsageLimitResetFromText(text, between, first) ?? null,
          dated: codexUsageLimitResetFromText('Try again at Nov 1st, 2026 1:30 AM.', between) ?? null,
          gapUpcoming: codexUsageLimitResetFromText('Try again at 2:30 AM.', gap - 90 * 60_000) ?? null,
          gapPassed: codexUsageLimitResetFromText('Try again at 2:30 AM.', gap) ?? null,
          datedGap: codexUsageLimitResetFromText('Try again at Mar 8th, 2026 2:30 AM.', gap) ?? null,
          feb30: codexUsageLimitResetFromText('Try again at Feb 30th, 2026 3:05 PM.', Date.parse('2026-02-28T00:00Z')) ?? null,
          apr31: codexUsageLimitResetFromText('Try again at Apr 31st, 2026 3:05 PM.', Date.parse('2026-04-30T00:00Z')) ?? null,
        }))
      `
    ],
    { encoding: 'utf8', env: { ...process.env, TZ: 'America/New_York' } }
  )
  expect(JSON.parse(output)).toEqual({
    repeated: Date.parse('2026-11-01T06:31Z'),
    first: Date.parse('2026-11-01T05:31Z'),
    replay: null,
    dated: Date.parse('2026-11-01T06:31Z'),
    gapUpcoming: null,
    gapPassed: null,
    datedGap: null,
    feb30: null,
    apr31: null
  })
})
