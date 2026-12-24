import { describe, expect, it } from 'vitest'
import type { Translate } from '@/i18n/use-translate'
import { DEFAULT_AGENT_SLOTS, setLeaderSlot } from '../../../../../shared/personal/agent-slots'
import {
  commitLocalizedSlotText,
  localizeSlotName,
  localizeSlotResponsibilities
} from './slot-display-i18n'

const englishFallbackT: Translate = ((_key: string, fallback?: string) =>
  fallback ?? _key) as Translate

describe('slot-display-i18n', () => {
  it('localizes all 6 built-in default slot names and responsibilities', () => {
    const defaultLeader = DEFAULT_AGENT_SLOTS[0]
    const defaultEngineer = DEFAULT_AGENT_SLOTS[1]
    const defaultAuditor = DEFAULT_AGENT_SLOTS[2]

    expect(localizeSlotName(defaultLeader, englishFallbackT)).toBe('Project Leader')
    expect(localizeSlotName(defaultEngineer, englishFallbackT)).toBe('Full-Stack Developer')
    expect(localizeSlotName(defaultAuditor, englishFallbackT)).toBe('Code Auditor')

    expect(localizeSlotResponsibilities(defaultLeader, englishFallbackT)).toContain(
      'Sole Layer 1 Leader'
    )
    expect(localizeSlotResponsibilities(defaultEngineer, englishFallbackT)).toContain(
      'Layer 2 frontline developer'
    )
    expect(localizeSlotResponsibilities(defaultAuditor, englishFallbackT)).toContain(
      'Layer 2 frontline auditor'
    )

    const claudePromoted = setLeaderSlot(DEFAULT_AGENT_SLOTS, 'claude-engineer')
    const agyAsWorker = claudePromoted.find((slot) => slot.id === 'agy-leader')!
    const claudeAsLeader = claudePromoted.find((slot) => slot.id === 'claude-engineer')!
    const codexPromoted = setLeaderSlot(DEFAULT_AGENT_SLOTS, 'codex-auditor')
    const codexAsLeader = codexPromoted.find((slot) => slot.id === 'codex-auditor')!

    expect(localizeSlotName(agyAsWorker, englishFallbackT)).toBe('General Frontline Worker')
    expect(localizeSlotName(claudeAsLeader, englishFallbackT)).toBe('Full-Stack Leader')
    expect(localizeSlotName(codexAsLeader, englishFallbackT)).toBe('Audit Leader')

    expect(localizeSlotResponsibilities(agyAsWorker, englishFallbackT)).toContain(
      'Layer 2 frontline worker'
    )
    expect(localizeSlotResponsibilities(claudeAsLeader, englishFallbackT)).toContain(
      'Full-Stack Lead'
    )
    expect(localizeSlotResponsibilities(codexAsLeader, englishFallbackT)).toContain('Quality Lead')
  })

  it('preserves custom, custom-slot, and mismatched-role text verbatim', () => {
    expect(
      localizeSlotName(
        { id: 'claude-worker-1', role: 'worker', name: '项目 Leader' },
        englishFallbackT
      )
    ).toBe('项目 Leader')
    expect(
      localizeSlotName({ id: 'agy-leader', role: 'leader', name: '代码审计员工' }, englishFallbackT)
    ).toBe('代码审计员工')
    expect(
      localizeSlotResponsibilities(
        {
          id: 'agy-leader',
          role: 'leader',
          responsibilities: DEFAULT_AGENT_SLOTS[2].responsibilities
        },
        englishFallbackT
      )
    ).toBe(DEFAULT_AGENT_SLOTS[2].responsibilities)
    expect(
      localizeSlotName(
        { id: 'claude-worker-1', role: 'worker', name: 'Frontend Architect' },
        englishFallbackT
      )
    ).toBe('Frontend Architect')
    expect(
      localizeSlotResponsibilities(
        { id: 'claude-worker-1', role: 'worker', responsibilities: 'Own design system tokens.' },
        englishFallbackT
      )
    ).toBe('Own design system tokens.')
  })

  it('returns null from commitLocalizedSlotText when built-in default text is unchanged', () => {
    const stored = DEFAULT_AGENT_SLOTS[0].name
    const localized = localizeSlotName(DEFAULT_AGENT_SLOTS[0], englishFallbackT)

    expect(commitLocalizedSlotText(localized, stored, localized)).toBeNull()
    expect(commitLocalizedSlotText(`  ${localized}  `, stored, localized)).toBeNull()
    expect(commitLocalizedSlotText(stored, stored, localized)).toBeNull()
    expect(commitLocalizedSlotText('  My Custom Leader  ', stored, localized)).toBe(
      'My Custom Leader'
    )
    expect(commitLocalizedSlotText('', stored, localized)).toBe('')
  })
})
