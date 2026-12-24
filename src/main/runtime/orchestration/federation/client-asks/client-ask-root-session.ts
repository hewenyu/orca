import type { OrchestrationDb } from '../../db/orchestration-db'
import type { OrcaRuntimeService } from '../../../orca-runtime'

const MAX_CHAIN = 32

export function clientAskRootSession(db: OrchestrationDb, address: string): string {
  let current = address
  const seen = new Set<string>([current])
  for (let depth = 0; depth < MAX_CHAIN; depth += 1) {
    const dispatch = db.getLatestDispatchForTerminal(current)
    const coordinator = dispatch ? db.getRun(dispatch.run_id)?.coordinator_handle : null
    if (!coordinator || seen.has(coordinator)) {
      return current
    }
    seen.add(coordinator)
    current = coordinator
  }
  return current
}

export function clientAskCallerBotId(
  _runtime: Pick<OrcaRuntimeService, 'bots' | 'getExistingOrchestrationDbForReceipts'>,
  _caller: string | null | undefined
): string | null {
  return null
}
