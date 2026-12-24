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

    expect(localizeSlotName(defaultLeader.name, englishFallbackT)).toBe('Project Leader')
    expect(localizeSlotName(defaultEngineer.name, englishFallbackT)).toBe('Full-Stack Developer')
    expect(localizeSlotName(defaultAuditor.name, englishFallbackT)).toBe('Code Auditor')

    expect(
      localizeSlotResponsibilities(defaultLeader.responsibilities, englishFallbackT)
    ).toContain('Sole Layer 1 Leader')
    expect(
      localizeSlotResponsibilities(defaultEngineer.responsibilities, englishFallbackT)
    ).toContain('Layer 2 frontline developer')
    expect(
      localizeSlotResponsibilities(defaultAuditor.responsibilities, englishFallbackT)
    ).toContain('Layer 2 frontline auditor')

    const claudePromoted = setLeaderSlot(DEFAULT_AGENT_SLOTS, 'claude-engineer')
    const agyAsWorker = claudePromoted.find((slot) => slot.id === 'agy-leader')!
    const claudeAsLeader = claudePromoted.find((slot) => slot.id === 'claude-engineer')!
    const codexPromoted = setLeaderSlot(DEFAULT_AGENT_SLOTS, 'codex-auditor')
    const codexAsLeader = codexPromoted.find((slot) => slot.id === 'codex-auditor')!

    expect(localizeSlotName(agyAsWorker.name, englishFallbackT)).toBe('General Frontline Worker')
    expect(localizeSlotName(claudeAsLeader.name, englishFallbackT)).toBe('Full-Stack Leader')
    expect(localizeSlotName(codexAsLeader.name, englishFallbackT)).toBe('Audit Leader')

    expect(localizeSlotResponsibilities(agyAsWorker.responsibilities, englishFallbackT)).toContain(
      'Layer 2 frontline worker'
    )
    expect(
      localizeSlotResponsibilities(claudeAsLeader.responsibilities, englishFallbackT)
    ).toContain('Full-Stack Lead')
    expect(
      localizeSlotResponsibilities(codexAsLeader.responsibilities, englishFallbackT)
    ).toContain('Quality Lead')
  })

  it('preserves user-edited custom names and responsibilities verbatim', () => {
    expect(localizeSlotName('Frontend Architect', englishFallbackT)).toBe('Frontend Architect')
    expect(localizeSlotName('自定义前端员工', englishFallbackT)).toBe('自定义前端员工')
    expect(localizeSlotResponsibilities('Own design system tokens.', englishFallbackT)).toBe(
      'Own design system tokens.'
    )
  })

  it('returns null from commitLocalizedSlotText when built-in default text is unchanged', () => {
    const stored = DEFAULT_AGENT_SLOTS[0].name
    const localized = localizeSlotName(stored, englishFallbackT)

    expect(commitLocalizedSlotText(localized, stored, localized)).toBeNull()
    expect(commitLocalizedSlotText(`  ${localized}  `, stored, localized)).toBeNull()
    expect(commitLocalizedSlotText(stored, stored, localized)).toBeNull()
    expect(commitLocalizedSlotText('  My Custom Leader  ', stored, localized)).toBe(
      'My Custom Leader'
    )
    expect(commitLocalizedSlotText('', stored, localized)).toBe('')
  })
})
