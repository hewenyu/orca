import { describe, expect, it } from 'vitest'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { setSourceControlActionDefault } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { getDefaultVoiceSettings } from '../../../../../shared/orca-profiles/constants'
import { planVoiceCleanupAgentChange } from './voice-cleanup-agent-change'

function setup({
  command,
  consentAgent,
  recipeAgent = consentAgent
}: {
  command: string
  consentAgent: 'claude' | 'custom'
  recipeAgent?: 'claude' | 'custom'
}) {
  const source = normalizeSourceControlAiSettings(undefined)
  return {
    settings: {
      sourceControlAi: {
        ...source,
        customAgentCommand: command,
        actions: setSourceControlActionDefault(source.actions, 'dictationCleanup', {
          agentId: recipeAgent
        })
      }
    },
    voiceSettings: {
      ...getDefaultVoiceSettings(),
      aiCleanup: true,
      aiCleanupConsentAgent: consentAgent
    }
  }
}

describe('planVoiceCleanupAgentChange', () => {
  it('asks for Custom consent when Custom has no command yet', () => {
    const input = setup({ command: '', consentAgent: 'claude' })
    expect(planVoiceCleanupAgentChange({ ...input, selection: 'custom' })).toEqual({
      kind: 'confirm',
      agentId: 'custom'
    })
  })

  it('keeps the consent gate while an approved Custom command is still unresolved', () => {
    const input = setup({ command: '', consentAgent: 'custom', recipeAgent: 'custom' })
    expect(planVoiceCleanupAgentChange({ ...input, selection: 'claude' })).toEqual({
      kind: 'confirm',
      agentId: 'claude'
    })
  })

  it('treats unsupported non-3 agents as custom fallback', () => {
    const input = setup({ command: '', consentAgent: 'claude' })
    expect(planVoiceCleanupAgentChange({ ...input, selection: 'opencode' })).toEqual({
      kind: 'confirm',
      agentId: 'custom'
    })
  })
})
