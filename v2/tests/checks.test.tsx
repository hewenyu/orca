import { expect, test } from 'nsh/test'
import type { Review } from '../desktop/review/service'
import { assertReviewedTarget, canMerge } from '../desktop/review/guard'

test('a single PR confirmation cannot authorize a different owner, branch, stack or cached answer', () => {
  const head = 'a'.repeat(40)
  const summary = {
    state: 'success' as const,
    passed: 1,
    pending: 0,
    failed: 0,
    neutral: 0,
    total: 1
  }
  const review: Review = {
    provider: 'github',
    number: 9,
    url: 'https://example.invalid/host/repo/pull/9',
    title: 'Document update',
    githubRepository: { host: 'example.invalid', owner: 'host', repo: 'repo' },
    baseRefName: 'personal',
    githubSingleBase: { ref: 'personal', sha: 'b'.repeat(40) },
    headSha: head,
    reviewDecision: 'APPROVED',
    status: 'success',
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    checksSummary: summary,
    updatedAt: ''
  }
  expect(canMerge(review, head)).toBe(true)
  const verify = (patch: Partial<Review>, providerRead = true, merge = true) =>
    assertReviewedTarget(head, review, { review: { ...review, ...patch }, providerRead }, merge)
  expect(verify({}).number).toBe(review.number)
  expect(() => verify({}, false)).toThrow('Could not verify')
  expect(() => verify({}, false, false)).toThrow('Could not verify')
  const changes: Partial<Review>[] = [
    { number: 11 },
    { state: 'draft' },
    { provider: 'gitlab' },
    { headSha: 'c'.repeat(40) },
    { baseRefName: 'main' },
    { githubRepository: { owner: 'host', repo: 'repo', host: 'other.invalid' } },
    { githubRepository: { owner: 'other', repo: 'repo', host: 'example.invalid' } },
    { githubSingleBase: { ref: 'personal', sha: 'd'.repeat(40) } },
    { githubSingleBase: undefined },
    { mergeable: 'CONFLICTING' },
    { mergeStateStatus: 'DIRTY' },
    { mergeQueueRequired: true },
    { checksSummary: { ...summary, state: 'failure', failed: 1, passed: 0 } },
    { reviewDecision: 'REVIEW_REQUIRED' },
    { reviewDecision: 'CHANGES_REQUESTED' },
    { status: 'pending' }
  ]
  for (const change of changes) {
    expect(() => verify(change)).toThrow('changed')
  }
})
