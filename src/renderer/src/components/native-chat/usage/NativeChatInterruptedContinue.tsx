import { useCallback, useId, useMemo } from 'react'
import { Play } from 'lucide-react'
import { useNativeChatViewGuard } from '../pane/ownership/native-chat-view-memory'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

import { wslHostDistroForTarget } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionLatestTurn } from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalCardSubmission } from '../../../../../shared/agent-session/requests/agent-session-queued-submission'
import { latestNativeChatOrcaStopCut } from '../../../../../shared/native-chat/transcript/continuation/native-chat-orca-stop-cut'
import { rowsBesideStreamedText } from '../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { AGENT_SESSION_CONTINUE_INTERRUPTED_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/stopping/agent-session-continue-interrupted-capability'
import {
  failNativeChatInterruptedContinue,
  nativeChatInterruptedContinueState,
  NO_NATIVE_CHAT_INTERRUPTED_CONTINUE_ATTEMPT,
  nativeChatInterruptedContinueAccepted
} from '../../../../../shared/native-chat/transcript/continuation/native-chat-interrupted-continue'
import type { NativeChatOrcaStopView } from '@/components/native-chat/messages/notices/native-chat-orca-stop-context'
import { useStructuredAgentSessionHostLabel } from '@/components/native-chat/pane/ownership/use-structured-agent-session-host-label'
import { useNativeChatTargetRestartResuming } from '@/components/native-chat-recovery/offers/native-chat-restart-runtimes'
import { useNativeChatLaunchResumePending } from '@/components/native-chat-recovery/offers/native-chat-launch-resume-decision'
import type { NativeChatComposerNoticeContent } from '@/components/native-chat/composer/controls/native-chat-composer-notice'

export type NativeChatInterruptedContinuation = {
  /** Host identity and continuation availability for the cut’s transcript row. */
  view: NativeChatOrcaStopView
  /** Show a failed Continue until retry, dismissal or continuation from any client. */
  continueError: (NativeChatComposerNoticeContent & { onDismiss: () => void }) | null
}

/** Offer continuation on the latest uncontinued stop cut; older hosts without this operation use ordinary sends. */
export function useNativeChatInterruptedContinuation(input: {
  target: RuntimeClientTarget
  sessionId: string
  journalItems: readonly AgentJournalRenderItem[]
  submissions: readonly AgentJournalCardSubmission[]
  latestTurn?: AgentSessionLatestTurn | null
  /** Also true while the host may take no turn: Continue starts one. */
  isWorking: boolean
  /** Stable; a Continue click is the user's newer action, so it clears the composer's error. */
  reportComposerError: (text: null) => void
}): NativeChatInterruptedContinuation {
  const t = useTranslate()
  const { target, sessionId, reportComposerError } = input
  const hostLabel = useStructuredAgentSessionHostLabel(target)
  const wslDistro = useAppStoreKey('runtimeEnvironments', (runtimeEnvironments) =>
    wslHostDistroForTarget(target, runtimeEnvironments)
  )
  const capability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_CONTINUE_INTERRUPTED_RUNTIME_CAPABILITY
  )
  const launchPending = useNativeChatLaunchResumePending() && target.kind === 'local'
  const resuming = useNativeChatTargetRestartResuming(target).includes(sessionId) || launchPending
  // Streaming reply text cannot change whether this stop can be continued.
  const structureRows = rowsBesideStreamedText(input.journalItems)
  const { submissions, latestTurn } = input
  const cut = useMemo(
    () => latestNativeChatOrcaStopCut(structureRows, submissions, undefined, latestTurn),
    [structureRows, submissions, latestTurn]
  )
  // Kept with the chat tab: a view released while Continue is being asked returns without offering it again.
  const [attempt, setAttempt] = useNativeChatViewGuard(
    'interrupted-continue',
    NO_NATIVE_CHAT_INTERRUPTED_CONTINUE_ATTEMPT
  )
  const {
    continueAvailable,
    offeredTurnItemId: offered,
    failed: failedHere
  } = nativeChatInterruptedContinueState({
    capability,
    cut,
    isWorking: input.isWorking,
    resuming,
    attempt
  })
  const continueNow = useCallback((): void => {
    if (offered === null) {
      return
    }
    const turnItemId = offered
    setAttempt({ asked: turnItemId, failedOn: null })
    reportComposerError(null)
    void nativeChatInterruptedContinueAccepted(
      callStructuredAgentSession<{ outcome?: string }>(target, 'agentSession.continueInterrupted', {
        sessionId,
        turnItemId
      })
    ).then((accepted) => {
      if (!accepted) {
        setAttempt((current) => failNativeChatInterruptedContinue(current, turnItemId))
      }
    })
  }, [offered, target, sessionId, reportComposerError, setAttempt])
  const remoteHost = target.kind === 'environment'
  const view = useMemo(
    () => ({
      hostLabel,
      remoteHost,
      wslDistro,
      continueAvailable,
      offeredTurnItemId: offered,
      continueNow
    }),
    [hostLabel, remoteHost, wslDistro, continueAvailable, offered, continueNow]
  )
  const failedText = t(
    'components.native-chat.interruptedContinue.failed',
    "Couldn't continue this chat. Try again, or send a message."
  )
  return {
    view,
    continueError: failedHere
      ? {
          text: failedText,
          onDismiss: () => setAttempt((current) => ({ ...current, failedOn: null }))
        }
      : null
  }
}

export function NativeChatInterruptedContinueButton({
  onContinue,
  disabled,
  label,
  explanation: shownExplanation
}: {
  onContinue: (hadFocus?: boolean) => void
  disabled?: boolean
  label?: string
  /** What Continue does here, when it is not picking up a reply Orca's stop cut off. */
  explanation?: string
}): React.JSX.Element {
  const t = useTranslate()
  const explanationId = useId()
  const explanation =
    shownExplanation ??
    t(
      'components.native-chat.interruptedContinue.explanation',
      'Continue, and the agent first checks whether its last step finished.'
    )
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="xs"
            aria-describedby={explanationId}
            onClick={(event) =>
              onContinue(event.currentTarget === event.currentTarget.ownerDocument.activeElement)
            }
            disabled={disabled}
          >
            <Play />
            {label ?? t('components.native-chat.interruptedContinue.continue', 'Continue')}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {explanation}
        </TooltipContent>
      </Tooltip>
      <span id={explanationId} className="sr-only">
        {explanation}
      </span>
    </>
  )
}
