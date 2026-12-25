import { tr } from '../i18n/language'
import type { Review, Source } from './service'

export function verified(r: Review) {
  const repo = r.githubRepository
  return (
    r.provider === 'github' &&
    !!r.headSha &&
    !!r.baseRefName &&
    !!repo &&
    typeof repo.host === 'string' &&
    !!repo.host &&
    typeof repo.repo === 'string' &&
    !!repo.repo &&
    typeof repo.owner === 'string' &&
    !!repo.owner
  )
}

export function canMerge(r: Review, head: string) {
  const base = r.githubSingleBase
  return (
    verified(r) &&
    !!base?.sha &&
    base.ref === r.baseRefName &&
    r.state === 'open' &&
    r.mergeable === 'MERGEABLE' &&
    r.headSha === head &&
    !r.mergeQueueRequired &&
    r.mergeStateStatus === 'CLEAN' &&
    (r.status === 'success' || r.status === 'neutral') &&
    (r.checksSummary?.state === 'success' || r.checksSummary?.state === 'none') &&
    (r.reviewDecision == null || r.reviewDecision === 'APPROVED')
  )
}

export function assertReviewedTarget(head: string, shown: Review, result: Source, merge: boolean) {
  const next = result.review
  if (!next || !result.providerRead) {
    throw new Error(
      tr('Could not verify the latest pull request with GitHub. Refresh before continuing.')
    )
  }
  if (
    !verified(shown) ||
    !verified(next) ||
    shown.url !== next.url ||
    shown.state !== next.state ||
    shown.number !== next.number ||
    shown.headSha !== next.headSha ||
    shown.baseRefName !== next.baseRefName ||
    shown.githubRepository?.owner !== next.githubRepository?.owner ||
    shown.githubRepository?.repo !== next.githubRepository?.repo ||
    shown.githubRepository?.host !== next.githubRepository?.host ||
    (merge &&
      (!canMerge(shown, head) ||
        !canMerge(next, head) ||
        shown.githubSingleBase?.sha !== next.githubSingleBase?.sha ||
        shown.reviewDecision !== next.reviewDecision ||
        shown.status !== next.status ||
        JSON.stringify(shown.checksSummary) !== JSON.stringify(next.checksSummary)))
  ) {
    throw new Error(
      tr(
        'The pull request, its target or its checks changed. Refresh and review the latest revision.'
      )
    )
  }
  return next
}
