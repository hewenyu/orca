import type { SinglePullRequestBase } from '../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { PullRequestLookupData } from '../lookup/pull-request-lookup-data'

export function matchesSingleReview(
  current: Pick<
    PullRequestLookupData,
    'number' | 'state' | 'isDraft' | 'stack' | 'headRefOid' | 'baseRefName' | 'baseRefOid'
  >,
  head: string | null | undefined,
  base: SinglePullRequestBase,
  number: number
): boolean {
  return (
    !!head &&
    current.number === number &&
    current.state.toUpperCase() === 'OPEN' &&
    current.isDraft === false &&
    !current.stack &&
    current.headRefOid === head &&
    current.baseRefName === base.ref &&
    current.baseRefOid === base.sha
  )
}
