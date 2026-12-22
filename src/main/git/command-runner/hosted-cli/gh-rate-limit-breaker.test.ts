import { afterEach, describe, expect, it } from 'vitest'
import {
  _resetGhRateLimitBreaker,
  getGhRateLimitBlockedUntilMs,
  ghRateLimitScopeKey,
  recordGhPrimaryRateLimit
} from './gh-rate-limit-breaker'

afterEach(() => {
  _resetGhRateLimitBreaker()
})

describe('GitHub request backoff', () => {
  it('isolates hosts and execution environments, then retries when the backoff expires', () => {
    const now = 1_000_000
    const native = ghRateLimitScopeKey('native', 'GitHub.com')
    const enterprise = ghRateLimitScopeKey('native', 'ghe.test:8443')
    const guest = ghRateLimitScopeKey('wsl:ubuntu', 'github.com')
    recordGhPrimaryRateLimit('core', now + 60_000, native)
    expect(getGhRateLimitBlockedUntilMs('core', now)).toBe(now + 60_000)
    expect(getGhRateLimitBlockedUntilMs('core', now, guest)).toBeNull()
    expect(getGhRateLimitBlockedUntilMs('core', now, enterprise)).toBeNull()
    expect(getGhRateLimitBlockedUntilMs('core', now + 60_000, native)).toBeNull()
  })
})
