import {
  isTerminalInputPaused,
  TerminalInputPausedError
} from '../../../terminal/input/terminal-input-admission'
import { assertLegacyAiVaultResumeCommandAllowed } from '../../../../ai-vault/structured-sessions/structured-session-ownership'
import { defineMethod } from '../../core'
import { isUntypedTerminalInput } from '../../../../../shared/terminal/input/terminal-untyped-input'
import { assertTerminalAgentSendable } from '../../terminal/terminal-agent-send-guard'
import { TerminalSend } from '../../../../../shared/rpc-contract/terminal/terminal-unary-params'
import type { RuntimeTerminalSend } from '../../../../../shared/terminal/runtime/runtime-terminal-send-contract'
import {
  assertTerminalSendExactPtyBinding,
  canonicalMobileViewportClient,
  commitMobileInputFloorClaim,
  getTerminalSendGuardRefusedReason,
  terminalInputSourceForClient,
  isTerminalSendGuardNotWritable,
  resolveMobileFloorClientId,
  validateMobileQueryReplyClientId,
  type MobileInputFloorClaimHolder
} from './terminal-input-delivery'
import { updateViewportForClient } from './terminal-viewport-update'
import {
  assertTerminalSendTextsWithinLimit,
  isGuardedCombinedTerminalSend
} from './terminal-send-pre-wake-refusal'
import {
  ensureUnsupportedTerminalPromptReceipt,
  observeReplayedTerminalPrompt
} from './terminal-prompt-receipt'
import { observeQuestionAnswerSend } from './terminal-send-question-answered'
import {
  TERMINAL_INPUT_SESSION_METHOD,
  withTerminalInputSequence
} from './terminal-send-input-sequence'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import { resolveLayer2WorkerCallerDispatch } from '../orchestration/two-layer-caller-guard'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../shared/orchestration/topology/two-layer-topology-policy'

// Every refused send reports the same zero-byte result, with the guard's reason when it has one.
function refusedSend(
  handle: string,
  refusedReason?: NonNullable<ReturnType<typeof getTerminalSendGuardRefusedReason>>
) {
  return {
    send: { handle, accepted: false, bytesWritten: 0, ...(refusedReason ? { refusedReason } : {}) }
  }
}

export const TERMINAL_SEND_METHODS = [
  defineMethod({
    name: 'terminal.send',
    permission: 'workspace',
    share: 'not-shared',
    params: TerminalSend,
    handler: withTerminalInputSequence(async (params, context, assertSequenceBinding) => {
      const { runtime, signal, orchestrationMutation } = context
      if (!PERSONAL_PHASE1_SURFACES.workerToWorkerChat) {
        const workerDispatch = resolveLayer2WorkerCallerDispatch(context)
        if (workerDispatch) {
          const targetPaneKey = runtime.getTerminalPaneKey?.(params.terminal) ?? null
          const isOwnTerminal =
            (Boolean(workerDispatch.assignee_handle) &&
              params.terminal === workerDispatch.assignee_handle) ||
            (Boolean(workerDispatch.assignee_pane_key) &&
              Boolean(targetPaneKey) &&
              targetPaneKey === workerDispatch.assignee_pane_key)
          if (!isOwnTerminal) {
            throw new OrchestrationError(
              TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
              `Orca Personal forbids Layer 2 workers from writing to another terminal (${params.terminal}). Report directly to your Layer 1 Dictator (run:${workerDispatch.run_id}).`,
              { effectsApplied: false }
            )
          }
        }
      }
      const inputSource = terminalInputSourceForClient(params.client, context.caller)
      await assertTerminalSendTextsWithinLimit(params)
      const resumeCheck = () => runtime.ensureStructuredAgentSessionHost()
      if (params.text) {
        await assertLegacyAiVaultResumeCommandAllowed(params.text, resumeCheck)
      }
      if (params.resolvedLaunchDraft?.text) {
        await assertLegacyAiVaultResumeCommandAllowed(params.resolvedLaunchDraft.text, resumeCheck)
      }
      const canonicalClient = canonicalMobileViewportClient(params.client, context.pairedDeviceId)
      const queryReplyClientId = validateMobileQueryReplyClientId(
        params,
        context.clientId,
        canonicalClient
      )
      const replayObservation = await observeReplayedTerminalPrompt(
        runtime,
        params.terminal,
        context.replayedMutationReceipt,
        params.waitSubmitMs,
        signal
      )
      if (replayObservation) {
        return replayObservation
      }
      if (isGuardedCombinedTerminalSend(params)) {
        return refusedSend(params.terminal)
      }
      // A slept agent resumes in place first, so every check below reads its woken process.
      if (params.inputKind !== 'query-reply' && (params.text || params.enter)) {
        await runtime.wakeSleptAgentHandle(params.terminal, { signal })
      }
      // Reject stale handles before evaluating driver/lock state on the wrong PTY (#7718).
      const leaf = runtime.resolveLiveLeafForHandle(params.terminal)
      const driver = leaf?.ptyId ? runtime.getDriver(leaf.ptyId) : null
      if (
        queryReplyClientId &&
        leaf?.ptyId &&
        (!runtime.isMobileTerminalQueryReplyAuthority(leaf.ptyId, queryReplyClientId) ||
          !runtime.shouldForwardTerminalQueryReply(leaf.ptyId, params.text!))
      ) {
        return refusedSend(params.terminal)
      }
      if (leaf?.ptyId && isTerminalInputPaused(runtime, leaf.ptyId, inputSource)) {
        return refusedSend(params.terminal)
      }
      if (
        leaf?.ptyId &&
        inputSource === 'desktop' &&
        params.client?.type === 'desktop' &&
        params.claimViewport === true &&
        params.viewport &&
        // Only deliberate input may claim viewport ownership; focus/query sends otherwise trigger resize wars (#26469).
        !(
          typeof params.text === 'string' &&
          isUntypedTerminalInput(params.text) &&
          params.enter !== true &&
          params.interrupt !== true
        )
      ) {
        const claim = await updateViewportForClient(
          runtime,
          leaf.ptyId,
          `send:${params.client.id}`,
          params.client,
          params.viewport,
          'desktop',
          'refresh',
          true
        )
        // Without a stream, sends cannot safely claim ownership; refuse stale geometry.
        if (!claim.updated || isTerminalInputPaused(runtime, leaf.ptyId, inputSource)) {
          return refusedSend(params.terminal)
        }
      }
      // Recheck permission and agent presence immediately before PTY acceptance.
      const assertSendPreconditions =
        params.requireAgentStatus === 'sendable'
          ? async (ptyId?: string): Promise<void> => {
              await assertTerminalAgentSendable({
                runtime,
                handle: params.terminal,
                assertWritable: () => {
                  assertTerminalSendExactPtyBinding(runtime, params.terminal, ptyId)
                }
              })
            }
          : undefined
      if (params.requireAgentStatus === 'sendable') {
        try {
          await assertSendPreconditions?.(leaf?.ptyId ?? undefined)
        } catch (error) {
          if (isTerminalSendGuardNotWritable(error)) {
            return refusedSend(params.terminal)
          }
          const refusedReason = getTerminalSendGuardRefusedReason(error)
          if (!refusedReason) {
            throw error
          }
          return refusedSend(params.terminal, refusedReason)
        }
      }
      const { requireStartupDialog } = params
      // Checked right before the bytes go out: the card's keys are aimed from the screen it was read off.
      const assertStartupDialogCurrent =
        requireStartupDialog !== undefined
          ? (ptyId?: string): void => {
              if (!ptyId || !runtime.claimStartupDialogChoice(ptyId, requireStartupDialog)) {
                throw new Error('terminal_guard_not_writable')
              }
            }
          : undefined
      const mobileFloorClientId = resolveMobileFloorClientId(driver, canonicalClient)
      const mobileFloorClaim: MobileInputFloorClaimHolder = { current: null }
      const beforeWrite =
        assertSequenceBinding ||
        assertSendPreconditions ||
        assertStartupDialogCurrent ||
        (orchestrationMutation && params.agentPrompt === true)
          ? async (ptyId?: string): Promise<void> => {
              assertSequenceBinding?.(ptyId)
              await assertSendPreconditions?.(ptyId)
              assertSequenceBinding?.(ptyId)
              assertStartupDialogCurrent?.(ptyId)
              if (orchestrationMutation && params.agentPrompt === true) {
                context.markMutationEffectPossible?.()
              }
            }
          : undefined
      const useSettledAgentPrompt =
        params.agentPrompt === true &&
        typeof params.text === 'string' &&
        params.text.length > 0 &&
        params.enter === true &&
        params.interrupt !== true &&
        params.client?.type === 'desktop' &&
        (await runtime.isTerminalRunningSettledPromptAgent(params.terminal))
      const reserveWrite =
        params.inputKind !== 'query-reply' && leaf?.ptyId && mobileFloorClientId
          ? (ptyId: string): void => {
              const claim = runtime.beginMobileInputFloor(ptyId, mobileFloorClientId)
              if (!claim) {
                throw new Error('mobile_input_floor_unavailable')
              }
              mobileFloorClaim.current = claim
            }
          : undefined
      const answered = observeQuestionAnswerSend(params, runtime)
      let result
      let acceptedPromptCheckpoint: { send: RuntimeTerminalSend } | undefined
      try {
        result = useSettledAgentPrompt
          ? await runtime.sendTerminalAgentPrompt(params.terminal, params.text!, {
              inputKind: 'driving',
              inputSource,
              beforeWrite,
              observationSignal: signal,
              ...(orchestrationMutation
                ? {
                    acceptQueued: true,
                    observationTimeoutMs: params.waitSubmitMs ?? 0,
                    requestId: orchestrationMutation.requestId,
                    onInputAccepted: (send) => {
                      acceptedPromptCheckpoint = { send }
                      context.recordMutationReceipt?.(acceptedPromptCheckpoint)
                    }
                  }
                : {})
            })
          : await runtime.sendTerminal(
              params.terminal,
              {
                text: params.text,
                enter: params.enter === true,
                interrupt: params.interrupt === true
              },
              {
                beforeWrite,
                inputSource,
                signal,
                // Why: a wire write carries no provenance beyond a client's own query reply.
                inputKind: params.inputKind === 'query-reply' ? 'query-reply' : 'driving',
                ...(params.requireWriteSettlement || params.inputSequence
                  ? { requireWriteSettlement: true as const }
                  : {}),
                ...(params.enter === true ? { waitForLaunchComposer: true as const } : {}),
                ...(reserveWrite ? { reserveWrite } : {}),
                ...(params.inputKind !== 'query-reply' && mobileFloorClientId
                  ? { afterWrite: () => commitMobileInputFloorClaim(mobileFloorClaim) }
                  : {})
              }
            )
      } catch (error) {
        mobileFloorClaim.current?.rollback()
        if (acceptedPromptCheckpoint) {
          return acceptedPromptCheckpoint
        }
        const refusedReason = getTerminalSendGuardRefusedReason(error)
        if (refusedReason) {
          return refusedSend(params.terminal, refusedReason)
        }
        if (error instanceof TerminalInputPausedError || isTerminalSendGuardNotWritable(error)) {
          return refusedSend(params.terminal)
        }
        throw error
      }
      if (result.accepted !== true) {
        mobileFloorClaim.current?.rollback()
      }
      if (
        result.accepted === true &&
        params.enter === true &&
        params.client?.type === 'mobile' &&
        params.resolvedLaunchDraft
      ) {
        runtime.notifyNativeChatLaunchDraftResolved(params.terminal, params.resolvedLaunchDraft)
      }
      if (orchestrationMutation && params.agentPrompt === true && !result.prompt) {
        result = ensureUnsupportedTerminalPromptReceipt(
          runtime,
          params.terminal,
          orchestrationMutation.requestId,
          result
        )
      }
      // Deliberate mobile input claims its driver floor; clientless sends use the current mobile driver.
      return { send: answered(result) }
    })
  }),
  TERMINAL_INPUT_SESSION_METHOD
]
