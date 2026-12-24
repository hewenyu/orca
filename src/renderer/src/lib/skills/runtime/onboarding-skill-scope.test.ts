import { describe, expect, it } from 'vitest'
import type {
  DiscoveredSkill,
  SkillDiscoverySource
} from '../../../../../shared/skills/discovery/skills'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { hasInstalledAgentSkill } from '@/hooks/skills/discovery/useInstalledAgentSkills'
import { resolveOnboardingSkillScope } from './onboarding-skill-scope'

const AGENTS_HOME = '/home/u/.agents/skills'
const sources: SkillDiscoverySource[] = [
  {
    id: 'agents',
    label: 'agents',
    path: AGENTS_HOME,
    sourceKind: 'home',
    providers: [],
    owner: null,
    exists: true
  },
  {
    id: 'claude',
    label: 'claude',
    path: '/home/u/.claude/skills',
    sourceKind: 'home',
    providers: [],
    owner: 'claude',
    exists: false
  }
]
const sharedOnly: DiscoveredSkill[] = [
  {
    id: 'sunshine-orchestration',
    name: 'sunshine-orchestration',
    description: null,
    providers: ['agent-skills'],
    sourceKind: 'home',
    sourceLabel: 'agents',
    rootPath: AGENTS_HOME,
    directoryPath: `${AGENTS_HOME}/sunshine-orchestration`,
    skillFilePath: `${AGENTS_HOME}/sunshine-orchestration/SKILL.md`,
    installed: true,
    updatedAt: null
  }
]

function terminalReadiness(selectedAgent: TuiAgent) {
  const scope = resolveOnboardingSkillScope({
    selectedAgent,
    chat: false,
    waitingForChatCatalog: false,
    projectTarget: { kind: 'local' }
  })
  const installed = hasInstalledAgentSkill(sharedOnly, 'sunshine-orchestration', {
    agent: scope.agent,
    sources
  })
  return { installed, target: scope.target }
}

describe('resolveOnboardingSkillScope', () => {
  it('does not count shared-only skills for a default terminal Claude and adds Claude to the install', () => {
    expect(terminalReadiness('claude')).toEqual({
      installed: false,
      target: { kind: 'local', includeAgent: 'claude' }
    })
  })

  it('keeps shared-only skills Done for a default terminal agent that reads them', () => {
    expect(terminalReadiness('codex')).toEqual({
      installed: true,
      target: { kind: 'local', includeAgent: 'codex' }
    })
  })

  it('installs for Antigravity into its own folders and ignores unsupported agents', () => {
    expect(terminalReadiness('antigravity').target).toEqual({
      kind: 'local',
      includeAgent: 'antigravity'
    })
    expect(terminalReadiness('openclaude').target).toEqual({
      kind: 'local'
    })
  })

  it('keeps Chat skill install available when the default agent is blank', () => {
    expect(
      resolveOnboardingSkillScope({
        selectedAgent: undefined,
        chat: true,
        waitingForChatCatalog: false,
        projectTarget: { kind: 'local' }
      })
    ).toEqual({
      agent: undefined,
      target: { kind: 'local' }
    })
  })

  it('still waits for the Chat catalog before scoping a Chat install', () => {
    expect(
      resolveOnboardingSkillScope({
        selectedAgent: 'claude',
        chat: true,
        waitingForChatCatalog: true,
        projectTarget: { kind: 'local' }
      }).target
    ).toBeNull()
  })
})
