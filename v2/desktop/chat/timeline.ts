import { computed, signal } from 'nsh'
import { projectStructuredAgentSessionMessages } from '../../../src/shared/agent-session/view/structured-agent-session-message-projection'
import { projectNativeChatTranscript } from '../../../src/shared/native-chat/transcript/native-chat-transcript-projection'
import { nativeChatTurnMembership } from '../../../src/shared/native-chat/transcript/turns/native-chat-turn-membership'
import {
  nativeChatForkInventory,
  nativeChatForkSupport,
  nativeChatRowOffersFork
} from '../../../src/shared/native-chat/transcript/turns/native-chat-fork-offer'
import { nativeChatRowOffersRewind } from '../../../src/shared/native-chat/transcript/turns/native-chat-rewind-eligibility'
import {
  agentSessionRewindContextFloor,
  agentSessionRewindTargetIds
} from '../../../src/shared/agent-session/lifecycle/rewind/agent-session-rewind-targets'
import {
  agentSessionContextFloorSequence,
  latestAgentSessionContextClearSequence
} from '../../../src/shared/agent-session/conversation-context/agent-session-context-clear'
import {
  AGENT_SESSION_REWIND_RUNTIME_CAPABILITY,
  AGENT_SESSION_REWIND_RECOVERY_CAPABILITY,
  AGENT_SESSION_REWIND_FILES_RUNTIME_CAPABILITY
} from '../../../src/shared/agent-session/capabilities/agent-session-runtime-capabilities'
import {
  AGENT_SESSION_CREATE_FORK_RUNTIME_CAPABILITY,
  AGENT_SESSION_CREATE_FORK_ORIGINAL_RUNTIME_CAPABILITY,
  AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY
} from '../../../src/shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  AGENT_SESSION_AGENTS_METHOD,
  decodeAgentSessionAgentsResult,
  type AgentSessionRegisteredAgent
} from '../../../src/shared/agent-session/agent-discovery/agent-session-registered-agents'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import type { journal } from './journal'
import type { selection } from './selection'
import type { SessionProps } from './session'
import { record } from '../shell/records'

export function timeline(
  { app, agent }: SessionProps,
  stream: ReturnType<typeof journal>,
  menu: ReturnType<typeof selection>,
  working: () => boolean
) {
  const { state } = stream
  const features = signal(new Set<string>())
  const chosen = signal<AgentSessionRegisteredAgent>()
  const has = (name: string) => features().has(name)
  const capability = (name: string) => (has(name) ? 'supported' : 'unsupported')
  async function observe() {
    const [result, agents] = await Promise.all([
      app.client.call('status.get'),
      app.client.call(AGENT_SESSION_AGENTS_METHOD)
    ])
    if (record(result) && Array.isArray(result.capabilities)) {
      features.set(new Set(result.capabilities.filter((key) => typeof key === 'string')))
    }
    chosen.set(decodeAgentSessionAgentsResult(agents)?.find((item) => item.agent === agent))
  }
  app.run(observe())
  const contents = computed(() => {
    const value = state()
    const messages = projectStructuredAgentSessionMessages(value.items, [], value.submissions)
    const result = projectNativeChatTranscript(messages, undefined, value)
    const { turnKeys, liveTurnKey, partialTurnKey } = nativeChatTurnMembership(
      result.conversation,
      value
    )
    const byId = new Map(result.conversation.map((row, index) => [row.id, turnKeys[index]]))
    return {
      ...result,
      byId,
      partialTurnKey,
      liveTurnKey,
      last: turnKeys.findLast((key) => key !== undefined)
    }
  })
  const index = computed(() => new Map(state().items.map((item) => [item.itemId, item])))
  const floor = () =>
    menu.options()?.contextUsage?.contextFloor ?? menu.options()?.threadGoal?.contextFloor
  const forkInfo = computed(() => ({
    support: nativeChatForkSupport(
      capability(AGENT_SESSION_CREATE_FORK_RUNTIME_CAPABILITY),
      chosen(),
      menu.options()?.forkSupport,
      capability(AGENT_SESSION_CREATE_FORK_ORIGINAL_RUNTIME_CAPABILITY)
    ),
    contextFloorSequence: Math.max(
      latestAgentSessionContextClearSequence(state().items),
      agentSessionContextFloorSequence(floor(), state().epoch)
    ),
    ...nativeChatForkInventory(state().items)
  }))
  function mayFork(message: NativeChatMessage) {
    const { byId, liveTurnKey, last } = contents()
    const key = byId.get(message.id)
    return (
      forkInfo().support.kind === 'known' &&
      message.state !== 'running' &&
      nativeChatRowOffersFork(
        {
          message,
          inSubagentSection: !byId.has(message.id),
          turnWorking: working() && (key === undefined || key === liveTurnKey),
          inLatestTurn: key !== undefined && key === last
        },
        forkInfo()
      )
    )
  }
  const sidePoint = computed(() => contents().conversation.findLast(mayFork))
  const targets = computed(() => {
    const support = menu.options()?.rewind
    if (
      !has(AGENT_SESSION_REWIND_RUNTIME_CAPABILITY) ||
      !has(AGENT_SESSION_REWIND_RECOVERY_CAPABILITY) ||
      !support?.supported
    ) {
      return
    }
    return agentSessionRewindTargetIds(
      state(),
      agentSessionRewindContextFloor(state(), floor()),
      !!support.portable
    )
  })
  const mayRewind = (message: NativeChatMessage) =>
    !!targets()?.has(message.id) &&
    nativeChatRowOffersRewind(
      message,
      { depth: 0, turnKey: contents().byId.get(message.id) },
      false
    )
  return {
    contents,
    index,
    mayFork,
    sidePoint,
    mayRewind,
    has,
    restoreFiles: () => has(AGENT_SESSION_REWIND_FILES_RUNTIME_CAPABILITY),
    canAsk: () => has(AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY)
  }
}
