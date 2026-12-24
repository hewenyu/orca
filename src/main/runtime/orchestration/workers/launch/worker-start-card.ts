import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type {
  AgentJournalAgentHandoffItem,
  AgentJournalAgentStartItem
} from '../../../../../shared/agent-session/journal/agent-journal-creation-facts'
import type { AgentMessageSender } from '../../../../../shared/agent-session/journal/agent-session-message-source'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { WORKER_AGENT_STARTING_STAGE } from '../../db/worker-dispatch/worker-awaiting-agent-stage'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../../addressing/orchestration-caller-identity'

export type AgentCreationCard = AgentJournalAgentStartItem | AgentJournalAgentHandoffItem

export function prepareAgentCreationCard(
  callerSessionId: string | undefined
): ((card: () => AgentCreationCard) => void) | null {
  try {
    const host = getStructuredAgentSessionHost()
    const destination = callerSessionId && host?.captureAgentStartDestination(callerSessionId)
    if (!host || !destination) {
      return null
    }
    const captured = Promise.resolve(destination).catch((error: unknown) => {
      logStartCardFailure(error)
      return null
    })
    return (card) => {
      const observedAt = Date.now()
      void captured
        .then(async (resolvedDestination) => {
          if (resolvedDestination) {
            await host.appendAgentStart(resolvedDestination, card(), observedAt)
          }
        })
        .catch(logStartCardFailure)
    }
  } catch (error) {
    logStartCardFailure(error)
    return null
  }
}

export function startedAgentSender(
  runtime: OrcaRuntimeService,
  address: string,
  agent: AgentType | null,
  dispatchId?: string
): AgentMessageSender {
  const sender = runtime.orchestrationSenderNames.sender(address, dispatchId)
  return sender.agent || !agent ? sender : { ...sender, agent }
}

type WorkerStarted = {
  ready: boolean
  reusedTerminal?: boolean
  dispatchId: string
  taskId: string
  workerAddress: string
  task: string
  agent?: AgentType | null
  followUp?: AgentJournalAgentStartItem['followUp']
}

export function dispatchWorkerStarted(
  ready: boolean,
  dispatchId: string,
  task: { id: string; spec: string },
  agent: AgentType | null
): WorkerStarted {
  const workerAddress = `dispatch:${dispatchId}`
  return { ready, dispatchId, taskId: task.id, workerAddress, task: task.spec, agent }
}

export async function prepareWorkerStartCard(
  runtime: OrcaRuntimeService,
  caller: OrchestrationEntryCaller | undefined
): Promise<(args: WorkerStarted) => void> {
  const callerSession = sessionCallerOf(caller)
  const publish = prepareAgentCreationCard(callerSession?.sessionId)
  return (args) => {
    if (args.ready && !args.reusedTerminal && publish) {
      publish(() => ({
        kind: 'agent-start',
        dispatchId: args.dispatchId,
        worker: startedAgentSender(
          runtime,
          args.workerAddress,
          args.agent ?? null,
          args.dispatchId
        ),
        task: args.task,
        ...(args.followUp ? { followUp: args.followUp } : {})
      }))
    }
  }
}

function logStartCardFailure(error: unknown): void {
  try {
    console.warn('[orchestration] recording a started agent in its caller chat failed', error)
  } catch {
    // Display bookkeeping cannot change a successful launch.
  }
}

export function recordWorkerStartOutcome(
  record: (started: WorkerStarted) => void,
  outcome: unknown,
  started: Omit<WorkerStarted, 'ready' | 'workerAddress'> & {
    workerAddress: string | undefined
    reusedTerminal: boolean
  }
): void {
  const state = outcome && typeof outcome === 'object' && 'state' in outcome ? outcome.state : null
  const stage = outcome && typeof outcome === 'object' && 'stage' in outcome ? outcome.stage : null
  const { workerAddress, ...card } = started
  const holdsBrief = state === 'starting' && stage === WORKER_AGENT_STARTING_STAGE
  if (workerAddress && (state === 'ready' || state === 'outcome_unknown' || holdsBrief)) {
    record({ ...card, workerAddress, ready: state === 'ready' })
  }
}
