import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import type { FollowUpContext, WorkerFollowUpPlan } from './worker-follow-up'

export function splitForItem<P extends { item?: string; files?: string[] }>(
  to: string,
  params: P
): { forItem: string | undefined; params: P } {
  const forItem = to.startsWith('dispatch:') ? params.item : undefined
  if (forItem === undefined) {
    return { forItem, params }
  }
  if (params.files?.length) {
    throw new OrchestrationError(
      'invalid_argument',
      "--file goes with --to bot:<name> --item <n>. A worker's new work names its files in --body. Nothing was sent.",
      { effectsApplied: false }
    )
  }
  return { forItem, params: { ...params, item: undefined } }
}

export function assertFollowUpForItem(
  forItem: string | undefined,
  followsUp: boolean,
  running = false
): void {
  if (forItem !== undefined && !followsUp) {
    const steerHint = running ? ' Omit --item to message this running worker now.' : ''
    throw new OrchestrationError(
      'invalid_argument',
      `--item gives a finished worker on this computer a follow-up for that item, and this one can't take one now.${steerHint} Nothing was sent.`,
      { effectsApplied: false }
    )
  }
}

export async function dropWorkingWorkerSameItem(args: {
  ctx: FollowUpContext
  db: OrchestrationDb
  addressedDispatchId: string
  forItem: string | undefined
  planFollowUp: (dispatchId: string) => WorkerFollowUpPlan | undefined
}): Promise<string | undefined> {
  if (args.forItem === undefined) {
    return undefined
  }
  const plan = args.planFollowUp(args.addressedDispatchId)
  if (plan?.kind === 'start') {
    return args.forItem
  }
  assertFollowUpForItem(args.forItem, false, true)
  return undefined
}

export async function assertSameItem(
  _ctx: FollowUpContext,
  _db: OrchestrationDb,
  _plan: Extract<WorkerFollowUpPlan, { kind: 'start' }>,
  _forItem: string
): Promise<void> {
  throw new OrchestrationError('invalid_argument', 'Bot items are disabled in Sunshine.', {
    effectsApplied: false
  })
}
