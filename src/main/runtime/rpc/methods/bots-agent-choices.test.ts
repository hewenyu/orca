import { afterEach, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { hostBotAgentChoices, hostOffersNewChatAgent } from './bots-agent-choices'

vi.mock('../../../preflight/workspace-agent-detection', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  detectAgentsOnHost: vi.fn(async () => [])
}))

afterEach(() => {
  vi.restoreAllMocks()
})

it('limits chat-only installations to supported local agents even when a stale host reports more', async () => {
  const runtime = new OrcaRuntimeService()
  vi.spyOn(runtime, 'requireStore').mockReturnValue(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: hostBotAgentChoices reads only agentDefaultSurface, defaultTuiAgent, disabledTuiAgents, and nativeChatProviders.
    {
      getSettings: () => ({ agentDefaultSurface: 'terminal', disabledTuiAgents: [] })
    } as never
  )
  vi.spyOn(runtime, 'subscribeStructuredAgentAvailability').mockImplementation((read) => {
    read([
      { agent: 'claude', state: 'available', chatProgram: 'available' },
      { agent: 'dsh', state: 'available', chatProgram: 'available' },
      { agent: 'copilot', state: 'available', chatProgram: 'installable' },
      { agent: 'grok', state: 'refused', reason: 'too-old', chatProgram: 'available' }
    ])
    return () => {}
  })

  const choices = await hostBotAgentChoices(runtime)
  expect(choices.agents).toEqual(['claude'])
  expect(choices.defaultAgent).toBe('claude')
  expect(choices.newChatAgents).toEqual([{ agent: 'claude' }])
  expect(choices.unavailable.dsh).toBeUndefined()
  expect(choices.unavailable.copilot).toBeUndefined()
  expect(await hostOffersNewChatAgent(runtime, 'claude')).toBe(true)
  expect(await hostOffersNewChatAgent(runtime, 'dsh')).toBe(false)
  expect(await hostOffersNewChatAgent(runtime, 'copilot')).toBe(false)
})
