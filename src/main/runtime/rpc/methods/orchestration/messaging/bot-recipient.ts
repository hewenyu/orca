import { OrchestrationError } from '../../../../orchestration/orchestration-error'

export function botAddressReach(
  _runtime: unknown,
  _db: unknown,
  _to: string,
  _sender: unknown,
  _options?: unknown
): { kind: 'none' } {
  return { kind: 'none' }
}

export async function receivingBot(
  _runtime: unknown,
  _reach: unknown,
  to: string
): Promise<{ bot: { id: string } }> {
  throw new OrchestrationError('not_found', `No bot matches ${to}.`, { effectsApplied: false })
}
