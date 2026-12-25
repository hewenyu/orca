import type {
  DiffComment,
  MobileDiffReviewState
} from '../../../src/shared/file-review/diff-comment-types'
import { DiffCommentSchema } from '../../../src/shared/file-review/diff-comment-schema'
import { sameDiffCommentRevision } from '../../../src/shared/file-review/diff-comment-mutation'
import { createMobileDiffComment } from '../../../mobile/src/source-control/review/review-notes/mobile-diff-comments'
import { mobileDiffReviewNotesForItem } from '../../../mobile/src/source-control/review/review-notes/mobile-diff-review-notes-for-item'
import {
  buildMobileDiffReviewQueue,
  type MobileDiffReviewQueueItem
} from '../../../mobile/src/source-control/review/diff-state/mobile-diff-review-queue'
import {
  buildMobileDiffIdentity,
  clearMobileDiffReviewFileReviewed,
  markMobileDiffReviewFileReviewed,
  normalizeMobileDiffReviewState
} from '../../../mobile/src/source-control/review/diff-state/mobile-diff-review-state'
import { comparison } from './compare-files'
import { status } from './status'
import { record } from '../shell/records'
import type { RuntimeRpcClient } from '../runtime'
import type { Workspace } from '../shell/catalog'
import type { GitStatusEntry as Change } from '../../../src/shared/git/status/git-status-types'
import type { Comparison } from './compare-files'

type Context = {
  client: RuntimeRpcClient
  worktree: string
  place: { tree: Pick<Workspace, 'id' | 'instanceId'> }
}

export type Selection = { start: number; line: number }
export function metadata(ctx: Context, value: unknown) {
  if (!record(value) || !record(value.worktree)) {
    throw new Error('Could not load review notes.')
  }
  const { id, instanceId } = ctx.place.tree
  if (value.worktree.id !== id || (value.worktree.instanceId ?? null) !== (instanceId ?? null)) {
    throw new Error('Workspace changed.')
  }
  return {
    comments: Array.isArray(value.worktree.diffComments)
      ? value.worktree.diffComments.flatMap((item) => {
          const result = DiffCommentSchema.safeParse(item)
          return result.success && result.data.worktreeId === id && result.data.body.trim()
            ? [result.data]
            : []
        })
      : [],
    reviewState: normalizeMobileDiffReviewState(value.worktree.mobileDiffReview)
  }
}
export async function queue(ctx: Context, cancel: AbortSignal) {
  const { client, worktree } = ctx
  const [changes, show] = await Promise.all([
    client.call('git.status', { worktree }, 30000, cancel),
    client.call('worktree.show', { worktree }, 30000, cancel)
  ])
  const details = status(changes)
  const data = metadata(ctx, show)
  const items = reviewItems(ctx.place.tree.id, details.entries, data)
  return { items, branch: details.branch, ...data }
}

export function reviewItems(
  worktreeId: string,
  statusEntries: Change[],
  data: ReturnType<typeof metadata>
) {
  return buildMobileDiffReviewQueue({
    worktreeId,
    statusEntries,
    branchEntries: [],
    ...data
  })
}

export async function loadDiff(ctx: Context, path: string, staged: boolean, cancel: AbortSignal) {
  const current = await queue(ctx, cancel)
  const item = current.items.find(
    (row) => row.filePath === path && row.scope === (staged ? 'staged' : 'unstaged')
  )
  if (!item) {
    throw new Error('Change no longer available. Refresh the change list.')
  }
  const reply = await ctx.client.call(
    'git.diff',
    { worktree: ctx.worktree, filePath: path, staged, oldPath: item.oldPath },
    30000,
    cancel
  )
  const data = comparison({ path }, reply)
  return reviewFor(item, data, current)
}

export function reviewFor(
  item: MobileDiffReviewQueueItem,
  data: Comparison,
  current: ReturnType<typeof metadata>
) {
  const content = buildMobileDiffIdentity([data.original, data.modified])
  const identity = JSON.stringify([item.diffIdentity, content, item.oldPath, data.binary])
  const unstagedDiffContentId = item.scope === 'staged' || data.binary ? undefined : content
  return {
    item,
    identity,
    data,
    unstagedDiffContentId,
    comments: current.comments,
    reviewState: current.reviewState
  }
}
export type Review = Awaited<ReturnType<typeof loadDiff>>

export function notes(review: Review) {
  const id = review.unstagedDiffContentId
  const { commentsByLine, staleCommentIds } = mobileDiffReviewNotesForItem(
    review.comments,
    review.item,
    id ? () => id : undefined
  )
  return Array.from(commentsByLine.values())
    .flat()
    .map((note) => ({ note, stale: staleCommentIds.has(note.id) }))
}

export function add(ctx: Context, review: Review, target: Selection, body: string, id: string) {
  const { item } = review
  const newNote = createMobileDiffComment({
    worktreeId: ctx.place.tree.id,
    filePath: item.filePath,
    oldPath: item.oldPath,
    lineNumber: target.line,
    startLine: target.start,
    body,
    id,
    createdAt: Date.now(),
    scope: item.scope === 'staged' ? 'staged' : 'unstaged',
    diffIdentity: item.diffIdentity,
    unstagedDiffContentId: review.unstagedDiffContentId
  })
  if (!newNote) {
    throw new Error('Enter a comment first.')
  }
  return [...review.comments, newNote]
}

function toggle(item: MobileDiffReviewQueueItem, state: MobileDiffReviewState) {
  return item.isReviewed
    ? clearMobileDiffReviewFileReviewed(state, item.key, Date.now())
    : markMobileDiffReviewFileReviewed(
        state,
        { ...item, scope: item.scope === 'staged' ? 'staged' : 'unstaged' },
        Date.now()
      )
}

export function store(ctx: Context, review: Review, comments: DiffComment[]) {
  return write(ctx, review, { diffComments: comments, diffCommentsBase: review.comments })
}

export async function markViewed(ctx: Context, review: Review, viewed: boolean) {
  const { item } = review
  if (item.isReviewed === viewed) {
    return review
  }
  return write(ctx, review, {
    mobileDiffReview: toggle(item, review.reviewState),
    mobileDiffReviewFileKey: item.key
  })
}

export async function remove(ctx: Context, review: Review, expected: DiffComment) {
  const current = review.comments.find((note) => note.id === expected.id)
  if (!current || !sameDiffCommentRevision(expected, current)) {
    return review
  }
  return write(ctx, review, { removeDiffCommentIfUnchanged: expected })
}

async function write(ctx: Context, review: Review, patch: Record<string, unknown>) {
  const { worktree, client } = ctx
  const { item } = review
  const result = await client.call('worktree.set', {
    worktree,
    mobileDiffReviewInstanceId: ctx.place.tree.instanceId ?? null,
    ...patch
  })
  const saved = metadata(ctx, result)
  const viewed = saved.reviewState.files[item.key]
  return {
    ...review,
    ...saved,
    item: {
      ...item,
      isReviewed:
        viewed?.reviewedAt !== undefined && viewed.reviewDiffIdentity === item.diffIdentity
    }
  }
}
