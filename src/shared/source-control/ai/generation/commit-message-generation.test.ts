import { describe, expect, it } from 'vitest'
import { getCommitMessageAgentSpec, listCommitMessageAgentIds } from './commit-message-agent-spec'
import { buildCommitMessagePrompt } from './commit-message-generation'

it('keeps legacy provider choices out of the local commit generator', () => {
  expect(listCommitMessageAgentIds().sort()).toEqual(['antigravity', 'claude', 'codex'])
  for (const retired of ['gemini', 'codebuddy', 'cline'] as const) {
    expect(getCommitMessageAgentSpec(retired)).toBeUndefined()
  }
})

describe('buildCommitMessagePrompt', () => {
  it('keeps an emoji straddling the section cap whole', () => {
    const prompt = buildCommitMessagePrompt(
      { branch: 'main', stagedSummary: 'M file.ts', stagedPatch: 'diff' },
      `${'x'.repeat(3_999)}😀 tail`
    )

    expect(prompt.isWellFormed()).toBe(true)
    expect(prompt).toContain(`${'x'.repeat(3_999)}\n\n[truncated: 7 characters omitted]`)
  })

  it('keeps an emoji straddling the staged diff cap whole', () => {
    const prompt = buildCommitMessagePrompt(
      {
        branch: 'main',
        stagedSummary: 'M file.ts',
        stagedPatch: `${'x'.repeat(59)}😀${'y'.repeat(100)}`
      },
      '',
      100
    )

    expect(prompt.isWellFormed()).toBe(true)
    expect(prompt).toContain(`${'x'.repeat(59)}\n...(diff truncated, 102 bytes omitted)\n`)
  })
})
