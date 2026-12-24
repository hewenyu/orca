import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentTurnHost } from '../turn-delivery/send-agent-turn'

export type ConversationSwitchRecord = Pick<
  AgentSessionRecord,
  'provider' | 'providerSwitchedAtFence' | 'stagedTargetSelection'
>

export type ConversationChat = StructuredAgentTurnHost &
  Pick<
    StructuredAgentSessionHost,
    | 'respondToPrompt'
    | 'cancel'
    | 'subscribeTurnCompletions'
    | 'journalReads'
    | 'currentWork'
    | 'publishedWork'
    | 'conversation'
  > & {
    deps: {
      store: {
        getConversation(sessionId: string): { currentFence: number; provider?: string } | null
        getRecord?(sessionId: string): ConversationSwitchRecord | null
      }
    }
  }

export type ConversationChatHost = {
  current: () => ConversationChat | null
  ensure: () => Promise<ConversationChat | null>
  onChanged: (listener: () => void) => () => void
}

export function runtimeChatHost(runtime: {
  ensureStructuredAgentSessionHost: () => Promise<void>
}): ConversationChatHost {
  return {
    current: getStructuredAgentSessionHost,
    ensure: async () => {
      await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
      return getStructuredAgentSessionHost()
    },
    onChanged: onStructuredAgentSessionHostChanged
  }
}

export function currentChat(chats: ConversationChatHost | undefined): ConversationChat | null {
  return chats?.current() ?? null
}
