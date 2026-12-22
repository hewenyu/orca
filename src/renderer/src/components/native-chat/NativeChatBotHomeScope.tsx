import { nativeChatFirstScreenSignIn } from '../../../../shared/bots/bot-first-screen'
import {
  useNativeChatBotKickoffView,
  type NativeChatBotKickoffView
} from './native-chat-bot-kickoff-view'
import { nativeChatStructuredStopControls } from './session/structured/writes/native-chat-structured-stop-controls'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import type { BotChatHome } from '../bots/bot-workspace'
import type { NativeChatStructuredComposerTransport } from './composer/submit/native-chat-structured-composer-transport'

type BotHomeController = Parameters<typeof useNativeChatBotKickoffView>[1] &
  Parameters<typeof nativeChatStructuredStopControls>[0]

/** A bot Chat's kickoff view, and Stop controls that know when a new bot is first speaking. */
export function useNativeChatBotHome(
  session: { messages: readonly NativeChatMessage[]; sessionId: string | null },
  controller: BotHomeController,
  transport: NativeChatStructuredComposerTransport,
  home: BotChatHome | null,
  hostExecution: { stopping: boolean }
) {
  const kickoff = useNativeChatBotKickoffView(
    session.messages,
    controller,
    transport,
    home,
    session.sessionId
  )
  return {
    kickoff,
    /** Its setup card stands in for the transcript, and offers what setup needs. */
    setupFailed: kickoff.firstScreen?.phase === 'failed',
    /** The sign-in its failed setup waits on, which its setup card offers. */
    signInOwed: nativeChatFirstScreenSignIn(kickoff.firstScreen),
    stopControls: nativeChatStructuredStopControls(controller, hostExecution.stopping, kickoff)
  }
}

export function NativeChatBotHomeScope({
  children
}: {
  kickoff: NativeChatBotKickoffView | undefined
  isVisible: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return <>{children}</>
}
