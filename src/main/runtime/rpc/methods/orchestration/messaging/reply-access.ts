import type { z } from 'zod'
import type {
  DispatchContextRow,
  MessageRow,
  QuestionRow,
  RunRow
} from '../../../../orchestration/db/orchestration-records'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { ORCHESTRATION_LEGACY_RUN_ID } from '../../../../../../shared/orchestration/orchestration-rpc-contract'
import type { ReplyParams } from '../../../../../../shared/rpc-contract/orchestration/orchestration-params'
import {
  assertCallerHandleMatchesEvidence,
  resolveRunScope,
  orchestrationCallerIdentity
} from '../runs/run-scope'
import type { OrchestrationAccessRuleInput } from '../access/orchestration-method-access'
import { helperQuestionAnswerer } from './helper-question-answerer'
import { getRemoteOwnedQuestion } from '../../../../orchestration/db/remote-owned/remote-dispatch-records'
import { enforceTwoLayerPlainMailReplyPolicy } from './two-layer-mail-guard'
import {
  NESTED_WORKER_DEPTH_EXCEEDED_CODE,
  NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS,
  STRICT_TWO_LAYER_MAX_DEPTH,
  nestedWorkerDepthExceededMessage
} from '../../../../../../shared/orchestration/workers/nested-worker-depth'

/** Who may answer: the helper a question was asked of, the Run's current consumer, or anyone for plain mail. */
export type ReplyAccess =
  | {
      kind: 'helper'
      original: MessageRow
      question: QuestionRow
      answerer: { dispatchId: string; consumerGeneration: number }
    }
  | { kind: 'run'; original: MessageRow; question: QuestionRow; run: RunRow }
  | { kind: 'message'; original: MessageRow }
  /** A question a worker on a paired server asked; the reply goes to that server. */
  | { kind: 'remote'; original: MessageRow; run: RunRow }

export function replyAccess({
  params,
  ctx,
  caller
}: OrchestrationAccessRuleInput<z.infer<typeof ReplyParams>>): ReplyAccess {
  const { runtime, legacyCoordinatorRunId } = ctx
  const db = runtime.getOrchestrationDb()
  const original = db.getMessageById(params.id)
  if (!original) {
    throw new Error(`Message not found: ${params.id}`)
  }
  if (
    legacyCoordinatorRunId &&
    (original.run_id !== legacyCoordinatorRunId ||
      (params.run !== undefined && params.run !== legacyCoordinatorRunId))
  ) {
    throw new OrchestrationError(
      'request_mismatch',
      `Message ${params.id} does not belong to this adopted Run.`,
      { effectsApplied: false }
    )
  }
  if (
    original.run_id === ORCHESTRATION_LEGACY_RUN_ID ||
    original.delivery_contract === 'legacy_direct' ||
    original.delivery_contract === 'audit_only'
  ) {
    throw new OrchestrationError(
      'legacy_read_only',
      'Legacy orchestration messages are inspect-only; no reply was applied.',
      { effectsApplied: false }
    )
  }
  const question = db.getQuestion(params.id)
  const remote = question ? undefined : getRemoteOwnedQuestion(db, params.id)
  if (remote) {
    // Answered by its Run's coordinator, as a question from a worker here is.
    const run = resolveRunScope(runtime, {
      runId: params.run ?? remote.run_id,
      callerTerminalHandle: caller,
      requireCurrentConsumer: true,
      legacyCoordinatorRunId,
      callerEvidence: ctx.orchestrationCompatibilityEvidence,
      callerSession: ctx.orchestrationCaller
    })
    if (run.id !== remote.run_id) {
      throw new Error(`Message not found: ${params.id}`)
    }
    return { kind: 'remote', original, run }
  }
  if (!question) {
    if (caller) {
      assertCallerHandleMatchesEvidence(runtime, caller, ctx.orchestrationCompatibilityEvidence)
    }
    const evidence = ctx.orchestrationCompatibilityEvidence
    const attested =
      ctx.orchestrationCompatibilityCallerAuthority ??
      (evidence ? runtime.verifyOrchestrationCompatibilityCaller(evidence) : null)
    const sessionCaller =
      ctx.orchestrationCaller && ctx.orchestrationCaller.kind !== 'peer'
        ? ctx.orchestrationCaller
        : undefined
    let senderAddress: string | null = null
    let senderPaneKey: string | null = null
    let senderOrcaSessionId: string | null = null
    let senderProcessIncarnation: string | null = null
    let fallbackDispatch: DispatchContextRow | undefined

    if (sessionCaller) {
      senderAddress = sessionCaller.address
      senderPaneKey = sessionCaller.paneKey
      senderOrcaSessionId = sessionCaller.orcaSessionId
      senderProcessIncarnation = sessionCaller.terminalHandle
        ? (runtime.getOrchestrationDispatchAuthority?.(sessionCaller.terminalHandle)
            ?.processIncarnation ?? null)
        : null
    } else if (attested) {
      senderAddress = attested.terminalHandle
      senderPaneKey = attested.paneKey
      senderOrcaSessionId = evidence?.agentSessionId ?? null
      senderProcessIncarnation = attested.processIncarnation
    } else if (caller) {
      const sender = orchestrationCallerIdentity(runtime, {
        handle: caller,
        paneKey: runtime.getTerminalPaneKey(caller),
        session: undefined
      })
      senderAddress = sender.address
      senderPaneKey = sender.paneKey ?? evidence?.paneKey ?? null
      senderOrcaSessionId = sender.orcaSessionId ?? evidence?.agentSessionId ?? null
      senderProcessIncarnation =
        runtime.getOrchestrationDispatchAuthority?.(caller)?.processIncarnation ?? null
    } else if (evidence?.terminalHandle || evidence?.paneKey || evidence?.agentSessionId) {
      senderAddress = evidence.terminalHandle ?? null
      senderPaneKey =
        evidence.paneKey ??
        (evidence.terminalHandle ? runtime.getTerminalPaneKey(evidence.terminalHandle) : null)
      senderOrcaSessionId = evidence.agentSessionId ?? null
      senderProcessIncarnation = evidence.terminalHandle
        ? (runtime.getOrchestrationDispatchAuthority?.(evidence.terminalHandle)
            ?.processIncarnation ?? null)
        : null
    } else if (original.to_handle.startsWith('dispatch:')) {
      fallbackDispatch = db.getDispatchContextById(original.to_handle.slice('dispatch:'.length))
      senderAddress = fallbackDispatch?.assignee_handle ?? null
      senderPaneKey = fallbackDispatch?.assignee_pane_key ?? null
      senderOrcaSessionId = fallbackDispatch?.assignee_orca_session_id ?? null
      senderProcessIncarnation = fallbackDispatch?.process_incarnation ?? null
    } else {
      const sender = orchestrationCallerIdentity(runtime, {
        handle: original.to_handle,
        paneKey: runtime.getTerminalPaneKey(original.to_handle),
        session: undefined
      })
      senderAddress = sender.address
      senderPaneKey = sender.paneKey
      senderOrcaSessionId = sender.orcaSessionId
      senderProcessIncarnation =
        runtime.getOrchestrationDispatchAuthority?.(original.to_handle)?.processIncarnation ?? null
    }

    enforceTwoLayerPlainMailReplyPolicy(db, {
      senderAddress,
      senderPaneKey,
      senderOrcaSessionId,
      senderProcessIncarnation,
      fallbackDispatch,
      originalRunId: original.run_id,
      originalFromHandle: original.from_handle
    })
    return { kind: 'message', original }
  }
  const answerer =
    params.run === undefined || params.run === question.run_id
      ? helperQuestionAnswerer(runtime, {
          question: original,
          from: caller,
          session: ctx.orchestrationCaller,
          evidence: ctx.orchestrationCompatibilityEvidence
        })
      : undefined
  if (answerer) {
    throw new OrchestrationError(
      NESTED_WORKER_DEPTH_EXCEEDED_CODE,
      nestedWorkerDepthExceededMessage(STRICT_TWO_LAYER_MAX_DEPTH + 1, STRICT_TWO_LAYER_MAX_DEPTH),
      { effectsApplied: false, nextSteps: [...NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS] }
    )
  }
  const run = resolveRunScope(runtime, {
    runId: params.run ?? question.run_id,
    callerTerminalHandle: caller,
    requireCurrentConsumer: true,
    legacyCoordinatorRunId,
    callerEvidence: ctx.orchestrationCompatibilityEvidence,
    callerSession: ctx.orchestrationCaller
  })
  return { kind: 'run', original, question, run }
}
