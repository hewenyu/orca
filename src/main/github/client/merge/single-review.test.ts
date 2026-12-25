import { expect, it } from 'vitest'
import { matchesSingleReview } from './single-review'

it('keeps a confirmed single merge on its original PR, commits and base branch', () => {
  const base = { ref: 'personal', sha: '1'.repeat(40) }
  const head = '2'.repeat(40)
  const pr = {
    number: 6,
    state: 'open',
    isDraft: false,
    baseRefName: base.ref,
    baseRefOid: base.sha,
    headRefOid: head
  }
  expect(matchesSingleReview(pr, head, base, 6)).toBe(true)
  expect(matchesSingleReview({ ...pr, state: 'OPEN' }, head, base, 6)).toBe(true)
  for (const update of [
    { number: 7 },
    { state: 'closed' },
    { isDraft: true },
    { baseRefName: 'main' },
    { baseRefOid: '3'.repeat(40) },
    { headRefOid: '4'.repeat(40) },
    { baseRefOid: undefined },
    { headRefOid: undefined },
    { isDraft: undefined },
    { stack: { number: 8, size: 3, position: 2, baseRefName: 'personal' } }
  ]) {
    expect(matchesSingleReview({ ...pr, ...update }, head, base, 6)).toBe(false)
  }
  expect(matchesSingleReview(pr, undefined, base, 6)).toBe(false)
})
