import type { OrchestrationEntryCaller } from '../../../../../orchestration/addressing/orchestration-caller-identity'
import type { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../../../../../orca-runtime'
import { resolveDispatchCreator } from '../../runs/dispatch-creator'
import {
  decideWorkerStartMode,
  readWorkerStartModeSettings
} from '../../structured-workers/orchestration-worker-start-mode'

export function startsInChatLineage(
  runtime: Pick<OrcaRuntimeService, 'bots'> & Parameters<typeof resolveDispatchCreator>[0],
  db: OrchestrationDb,
  params: { from?: string; retryOf?: string; chatLineage?: true },
  caller: OrchestrationEntryCaller | undefined,
  followUpOf?: string
): boolean {
  if (params.chatLineage === true && caller?.kind === 'peer') {
    return true
  }
  const earlier = [params.retryOf, followUpOf].filter((id): id is string => Boolean(id))
  if (earlier.some((id) => db.getDispatchContextById(id)?.chat_lineage === 1)) {
    return true
  }
  return db.creatorStartsChatWorkers(resolveDispatchCreator(runtime, params.from, caller))
}

export function decideStartMode(
  runtime: Parameters<typeof startsInChatLineage>[0] &
    Parameters<typeof readWorkerStartModeSettings>[0],
  db: OrchestrationDb,
  params: Parameters<typeof decideWorkerStartMode>[0]['params'] & {
    from?: string
    retryOf?: string
    chatLineage?: true
  },
  caller: OrchestrationEntryCaller | undefined,
  followUp: { of: string } | undefined
): { mode: ReturnType<typeof decideWorkerStartMode>; chatLineage: boolean } {
  const chatLineage = startsInChatLineage(runtime, db, params, caller, followUp?.of)
  const settings = readWorkerStartModeSettings(runtime)
  return { mode: decideWorkerStartMode({ params, settings, chatLineage }), chatLineage }
}

export function lineageModeForResolvedAgent(
  runtime: Parameters<typeof readWorkerStartModeSettings>[0],
  decided: ReturnType<typeof decideWorkerStartMode>,
  start: {
    chatLineage?: boolean
    params: Parameters<typeof decideWorkerStartMode>[0]['params']
    agent: string | undefined
  }
): ReturnType<typeof decideWorkerStartMode> {
  if (!start.chatLineage || !start.agent || start.agent === start.params.agent) {
    return decided
  }
  return decideWorkerStartMode({
    params: { ...start.params, agent: start.agent },
    settings: readWorkerStartModeSettings(runtime),
    chatLineage: true
  })
}

export async function noteTerminalFallbackOnItem(
  _runtime: unknown,
  _start: { itemUid?: string; chatLineage: boolean; terminal?: string },
  _receipt: unknown
): Promise<void> {}
