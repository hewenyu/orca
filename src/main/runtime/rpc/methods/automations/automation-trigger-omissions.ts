import type { RpcContext } from '../../core'
import type { Automation } from '../../../../../shared/automations/automation-definition'
import { onceClaimed } from '../../../../../shared/automation-once'

export function firedWaits(
  runtime: Pick<RpcContext['runtime'], 'listAutomationRunsByAutomation'>,
  automations: readonly Automation[]
): string[] {
  const waits = automations.filter((automation) => automation.once).map(({ id }) => id)
  if (waits.length === 0) {
    return []
  }
  try {
    const runs = runtime.listAutomationRunsByAutomation(waits)
    return waits.filter((id) => onceClaimed(runs.get(id) ?? []))
  } catch {
    return []
  }
}

export async function triggerOmissions(
  _context: RpcContext,
  _rows: readonly Automation[],
  _fired?: string[]
): Promise<{ omittedTriggerIds?: Record<string, string[]> }> {
  return {}
}
