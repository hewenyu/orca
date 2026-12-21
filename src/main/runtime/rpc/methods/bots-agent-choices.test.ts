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

it('reports a chat-only installed supported agent as runnable under terminal default and omits unsupported agents', async () => {
  const runtime = new OrcaRuntimeService()
  vi.spyOn(runtime, 'requireStore').mockReturnValue(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: hostBotAgentChoices reads only agentDefaultSurface, defaultTuiAgent, disabledTuiAgents, and nativeChatProviders.
    {
      getSettings: () => ({ agentDefaultSurface: 'terminal', disabledTuiAgents: [] })
    } as never
  )
  vi.spyOn(runtime, 'subscribeStructuredAgentAvailability').mockImplementation((read) => {
    read([
      { agent: 'antigravity', state: 'available', chatProgram: 'available' },
      { agent: 'claude', state: 'available', chatProgram: 'installable' },
      { agent: 'codex', state: 'refused', reason: 'too-old', chatProgram: 'available' },
      { agent: 'dsh', state: 'available', chatProgram: 'available' }
    ])
    return () => {}
  })

  const choices = await hostBotAgentChoices(runtime)
  expect(choices.agents).toEqual(['antigravity'])
  expect(choices.defaultAgent).toBe('antigravity')
  expect(choices.newChatAgents).toEqual([{ agent: 'antigravity' }])
  expect(choices.unavailable.antigravity).toBeUndefined()
  expect(choices.unavailable.claude).toBe('not-installed')
  expect(await hostOffersNewChatAgent(runtime, 'antigravity')).toBe(true)
  expect(await hostOffersNewChatAgent(runtime, 'claude')).toBe(false)
  expect(await hostOffersNewChatAgent(runtime, 'dsh')).toBe(false)
})
