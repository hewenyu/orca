// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { AgentMessageSender } from '../../../../../../shared/agent-session/journal/agent-session-message-source'
import { useAgentMessageSenderName } from './native-chat-agent-message-sender-label'

const HOME = 'folder:home'
const TARGET = { kind: 'environment', environmentId: 'env-1' } as const
afterEach(cleanup)

it('keeps a sender’s saved name in imported chat history', () => {
  const sender: AgentMessageSender = {
    party: { address: 'bot:archived', terminalHandle: null, orcaSessionId: null },
    name: 'Saved Bot',
    bot: true
  }
  expect(renderHook(() => useAgentMessageSenderName(sender, HOME, TARGET)).result.current).toBe(
    'Saved Bot'
  )
})

it('maps internal orca:* system sender addresses to plain labels locally and across paired hosts', () => {
  const cases = [
    ['orca:automations', 'Automations'],
    ['orca:items', 'Items'],
    ['orca:background-tasks', 'Background tasks'],
    ['orca:side-chat', 'Side chat']
  ] as const
  for (const [address, expected] of cases) {
    const localSender: AgentMessageSender = {
      party: { address, terminalHandle: null, orcaSessionId: null },
      name: null
    }
    const pairedSender: AgentMessageSender = {
      party: { address: `${address} on Studio Mac`, terminalHandle: null, orcaSessionId: null },
      name: null
    }
    expect(renderHook(() => useAgentMessageSenderName(localSender, HOME)).result.current).toBe(
      expected
    )
    expect(renderHook(() => useAgentMessageSenderName(pairedSender, HOME)).result.current).toBe(
      `${expected} on Studio Mac`
    )
  }
})
