import { describe, expect, it } from 'vitest'
import type { ProjectDefaultLeaderLaunch } from '../../../../shared/personal/repo-orchestration-config'
import { mergeProjectLeaderLaunchInputs } from './project-default-leader'

const LEADER_LAUNCH: ProjectDefaultLeaderLaunch = {
  source: 'project',
  slotId: 'leader',
  name: 'Leader',
  harness: 'claude',
  agent: 'claude',
  model: 'opus',
  effort: 'high'
}

describe('mergeProjectLeaderLaunchInputs', () => {
  it('merges leader effort into both sessionOptions and chatSessionOptions when sessionOptions sets matching model only', () => {
    const result = mergeProjectLeaderLaunchInputs({
      quickAgent: 'claude',
      leaderLaunch: LEADER_LAUNCH,
      launchInputs: { sessionOptions: { model: 'opus' } },
      legacyLaunchInputs: { sessionOptions: { model: 'opus' } }
    })

    expect(result.launchInputs?.sessionOptions).toEqual({ model: 'opus', effort: 'high' })
    expect(result.launchInputs?.chatSessionOptions).toEqual({ model: 'opus', effort: 'high' })
    expect(result.legacyLaunchInputs?.sessionOptions).toEqual({ model: 'opus', effort: 'high' })
    expect(result.legacyLaunchInputs?.chatSessionOptions).toEqual({
      model: 'opus',
      effort: 'high'
    })
  })

  it('merges leader model into both views while preserving explicit sessionOptions effort', () => {
    const result = mergeProjectLeaderLaunchInputs({
      quickAgent: 'claude',
      leaderLaunch: LEADER_LAUNCH,
      launchInputs: { sessionOptions: { effort: 'low' } },
      legacyLaunchInputs: { sessionOptions: { effort: 'low' } }
    })

    expect(result.launchInputs?.sessionOptions).toEqual({ model: 'opus', effort: 'low' })
    expect(result.launchInputs?.chatSessionOptions).toEqual({ model: 'opus', effort: 'low' })
    expect(result.legacyLaunchInputs?.sessionOptions).toEqual({ model: 'opus', effort: 'low' })
    expect(result.legacyLaunchInputs?.chatSessionOptions).toEqual({ model: 'opus', effort: 'low' })
  })

  it('merges sessionOptions and chatSessionOptions independently without leaking effort onto a different chat model', () => {
    const result = mergeProjectLeaderLaunchInputs({
      quickAgent: 'claude',
      leaderLaunch: LEADER_LAUNCH,
      launchInputs: {
        sessionOptions: { model: 'opus' },
        chatSessionOptions: { model: 'haiku' }
      },
      legacyLaunchInputs: {
        sessionOptions: { model: 'opus' },
        chatSessionOptions: { model: 'haiku' }
      }
    })

    expect(result.launchInputs?.sessionOptions).toEqual({ model: 'opus', effort: 'high' })
    expect(result.launchInputs?.chatSessionOptions).toEqual({ model: 'haiku' })
    expect(result.legacyLaunchInputs?.sessionOptions).toEqual({ model: 'opus', effort: 'high' })
    expect(result.legacyLaunchInputs?.chatSessionOptions).toEqual({ model: 'haiku' })
  })

  it('does not leak leader effort when sessionOptions specifies a different model', () => {
    const result = mergeProjectLeaderLaunchInputs({
      quickAgent: 'claude',
      leaderLaunch: LEADER_LAUNCH,
      launchInputs: { sessionOptions: { model: 'haiku' } },
      legacyLaunchInputs: { sessionOptions: { model: 'haiku' } }
    })

    expect(result.launchInputs?.sessionOptions).toEqual({ model: 'haiku' })
    expect(result.launchInputs?.chatSessionOptions).toEqual({ model: 'haiku' })
    expect(result.legacyLaunchInputs?.sessionOptions).toEqual({ model: 'haiku' })
    expect(result.legacyLaunchInputs?.chatSessionOptions).toEqual({ model: 'haiku' })
  })
})
