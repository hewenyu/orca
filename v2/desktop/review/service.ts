import { tr } from '../i18n/language'
import type { PRCheckDetail } from '../../../src/shared/github/checks/check-types'
import type { PRComment } from '../../../src/shared/github/comments/comment-types'
import type {
  HostedReviewInfo,
  HostedReviewCreationEligibility
} from '../../../src/shared/source-control/hosted-review/hosted-review-contracts'
import { supportsHostedReviewCreation } from '../../../src/shared/source-control/hosted-review/hosted-review-creation-providers'
import { status, type Status } from '../git/status'
import { record, type Workspace } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'
import { assertReviewedTarget } from './guard'
import { webAddress } from '../inspector/external'

export type Review = HostedReviewInfo
export type Eligibility = HostedReviewCreationEligibility
export type Check = PRCheckDetail
export type Comment = PRComment
export type Target = ReturnType<typeof target>
export type Source =
  | { review: Review; providerRead: boolean; eligibility?: never }
  | { eligibility: Eligibility; review?: never }

export function target(tree: Workspace, state: Status) {
  return {
    id: tree.id,
    repo: `id:${tree.repoId}`,
    branch: state.branch,
    head: state.head,
    upstream: state.upstream,
    behind: state.behind,
    ahead: state.ahead,
    changed: !!state.entries.length,
    operation: state.operation,
    linkedGitHubPR: tree.linkedPR,
    linkedGitLabMR: tree.linkedGitLabMR,
    linkedAzureDevOpsPR: tree.linkedAzureDevOpsPR,
    linkedGiteaPR: tree.linkedGiteaPR,
    linkedBitbucketPR: tree.linkedBitbucketPR
  }
}

function identity(t: Target) {
  const {
    repo,
    branch,
    head,
    linkedGitHubPR,
    linkedGitLabMR,
    linkedBitbucketPR,
    linkedAzureDevOpsPR,
    linkedGiteaPR
  } = t
  return {
    repo,
    branch,
    currentHeadOid: head || null,
    linkedGitHubPR,
    linkedGitLabMR,
    linkedBitbucketPR,
    linkedAzureDevOpsPR,
    linkedGiteaPR
  }
}

function validReview(item: unknown): item is Review {
  return (
    record(item) &&
    typeof item.provider === 'string' &&
    typeof item.title === 'string' &&
    typeof item.number === 'number' &&
    Number.isSafeInteger(item.number) &&
    item.number > 0 &&
    ['open', 'closed', 'draft', 'merged'].includes(String(item.state)) &&
    webAddress(item.url)
  )
}

function isEligibility(item: unknown): item is Eligibility {
  return (
    record(item) &&
    typeof item.provider === 'string' &&
    typeof item.canCreate === 'boolean' &&
    (item.review === null || (record(item.review) && webAddress(item.review.url))) &&
    (item.head == null || typeof item.head === 'string') &&
    (item.defaultBaseRef == null || typeof item.defaultBaseRef === 'string')
  )
}

async function eligible(app: Desktop, t: Target, signal?: AbortSignal, base?: string) {
  const result = await app.client.call(
    'hostedReview.getCreationEligibility',
    {
      ...identity(t),
      worktree: `id:${t.id}`,
      base,
      hasUncommittedChanges: t.changed,
      hasUpstream: t.upstream,
      ahead: t.ahead,
      behind: t.behind
    },
    45000,
    signal
  )
  if (!isEligibility(result)) {
    throw new Error(tr('Could not verify the remote and base branch.'))
  }
  return result
}

export async function readReview(
  app: Desktop,
  t: Target,
  manual = false,
  signal?: AbortSignal,
  active = true
): Promise<Source> {
  const reply = await app.client.call(
    'hostedReview.forBranch',
    {
      ...identity(t),
      reportReadOutcome: true,
      active,
      force: manual,
      userRefresh: manual
    },
    45000,
    signal
  )
  if (!record(reply) || !('review' in reply)) {
    throw new Error(tr('The review service did not return a result.'))
  }
  if (validReview(reply.review)) {
    return { review: reply.review, providerRead: reply.readOutcome === 'provider' }
  }
  if (reply.review !== null) {
    throw new Error(tr('Could not verify the review for this branch.'))
  }
  return { eligibility: await eligible(app, t, signal) }
}

function github(t: Target, review: Review) {
  if (review.provider !== 'github') {
    throw new Error(tr('Open this review on its hosting service.'))
  }
  return { repo: t.repo, prNumber: review.number, prRepo: review.githubRepository }
}

export async function checks(
  app: Desktop,
  t: Target,
  review: Review,
  manual: boolean,
  signal: AbortSignal
) {
  const result = await app.client.call(
    'github.prChecks',
    {
      ...github(t, review),
      headSha: review.headSha,
      reason: manual ? 'manual' : 'visible',
      userRefresh: manual,
      noCache: manual
    },
    45000,
    signal
  )
  if (
    !Array.isArray(result) ||
    !result.every(
      (item): item is Check =>
        record(item) && typeof item.name === 'string' && typeof item.status === 'string'
    )
  ) {
    throw new Error(tr('Could not read the checks for this commit.'))
  }
  return result
}

export async function comments(
  app: Desktop,
  t: Target,
  review: Review,
  manual: boolean,
  signal: AbortSignal
) {
  const result = await app.client.call(
    'github.prComments',
    { ...github(t, review), noCache: manual },
    45000,
    signal
  )
  if (
    !Array.isArray(result) ||
    !result.every(
      (item): item is Comment =>
        record(item) &&
        typeof item.body === 'string' &&
        typeof item.author === 'string' &&
        typeof item.id === 'number'
    )
  ) {
    throw new Error(tr('Could not read the review conversation.'))
  }
  return result
}

function outcome(reply: unknown) {
  if (!record(reply) || reply.ok !== true) {
    throw new Error(
      record(reply) && typeof reply.error === 'string'
        ? reply.error
        : tr('Result unknown. Refresh the review before trying again.')
    )
  }
  return reply
}
export async function assertCurrent(app: Desktop, t: Target) {
  const tree = app.catalog.active()
  if (!tree || tree.id !== t.id) {
    throw new Error(tr('Return to the original workspace before continuing.'))
  }
  const latest = status(await app.source.read(t.id, 'status'))
  if (
    JSON.stringify(target(tree, latest)) !== JSON.stringify(t) ||
    app.catalog.activeId() !== t.id
  ) {
    app.source.refresh()
    throw new Error(tr('The branch has changed. Refresh the review first.'))
  }
}
export function canCreate(input: Eligibility) {
  return (
    input.canCreate &&
    input.review === null &&
    input.reviewLookupOutcome === 'not_found' &&
    supportsHostedReviewCreation(input.provider)
  )
}
export async function create(
  app: Desktop,
  t: Target,
  original: Eligibility,
  form: { base: string; title: string; body: string; draft: boolean; useTemplate: boolean }
) {
  const next = await eligible(app, t, undefined, form.base)
  if (!canCreate(next) || next.provider !== original.provider || next.head !== original.head) {
    throw new Error(
      tr('Review creation is no longer available. Refresh Checks and verify the branch.')
    )
  }
  await assertCurrent(app, t)
  const result = outcome(
    await app.client.call(
      'hostedReview.create',
      {
        repo: t.repo,
        worktree: `id:${t.id}`,
        provider: next.provider,
        head: next.head || t.branch,
        ...form
      },
      90000
    )
  )
  if (!webAddress(result.url)) {
    throw new Error(tr('Refresh to confirm creation before trying again.'))
  }
  app.toast(tr('Created {{url}}', { url: result.url }))
  return result.url
}
type Action = 'markPRReadyForReview' | 'markPRDraft' | 'rerunPRChecks' | 'mergePR' | 'updatePRState'
export type Change = {
  action: Action
  method?: 'merge' | 'squash' | 'rebase'
  failedOnly?: boolean
}

export async function modify(app: Desktop, t: Target, review: Review, change: Change) {
  const result = await readReview(app, t, true)
  const next = assertReviewedTarget(t.head, review, result, change.action === 'mergePR')
  await assertCurrent(app, t)
  const { action } = change
  const params =
    action === 'mergePR'
      ? {
          method: change.method,
          expectedHeadSha: review.headSha,
          expectedSingleBase: review.githubSingleBase
        }
      : action === 'rerunPRChecks'
        ? { headSha: review.headSha, failedOnly: change.failedOnly }
        : action === 'updatePRState'
          ? { updates: { state: next.state === 'closed' ? 'open' : 'closed' } }
          : {}
  const reply = await app.client.call(`github.${action}`, { ...github(t, next), ...params }, 90000)
  outcome(reply)
}
