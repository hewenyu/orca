import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AGENT_SLOTS,
  formatAgentSlotsBriefForDictator,
  fromOrcaAgentId,
  getDictatorSlot,
  getWorkerSlots,
  normalizeAgentSlots,
  removeAgentSlot,
  setDictatorSlot,
  toOrcaAgentId,
  upsertAgentSlot,
  type AgentSlot
} from './agent-slots'

describe('Agent Slots and sole Dictator invariants', () => {
  it('supports multiple slots on the same harness while enforcing a single dictator', () => {
    const claudeImpl: AgentSlot = {
      id: 'claude-impl',
      name: 'Claude Impl',
      harness: 'claude',
      launchConfig: { modelLabel: 'Opus', extraArgs: ['--profile', 'impl'] },
      preferenceNote: 'Heavy implementation work',
      isDictator: false
    }
    const claudeReview: AgentSlot = {
      id: 'claude-review',
      name: 'Claude Review',
      harness: 'claude',
      launchConfig: { modelLabel: 'Sonnet' },
      preferenceNote: 'Fast doc and diff checks',
      isDictator: false
    }

    let slots = normalizeAgentSlots(DEFAULT_AGENT_SLOTS)
    slots = upsertAgentSlot(slots, claudeImpl)
    slots = upsertAgentSlot(slots, claudeReview)

    expect(slots.filter((s) => s.harness === 'claude')).toHaveLength(3)
    expect(slots.filter((s) => s.isDictator)).toHaveLength(1)
    expect(getDictatorSlot(slots)?.id).toBe('agy-dictator')
  })

  it('demotes the previous dictator when upserting or switching to a new dictator slot', () => {
    let slots = normalizeAgentSlots(DEFAULT_AGENT_SLOTS)
    slots = setDictatorSlot(slots, 'claude-executor')
    expect(getDictatorSlot(slots)?.id).toBe('claude-executor')
    expect(slots.filter((s) => s.isDictator)).toHaveLength(1)

    slots = upsertAgentSlot(slots, {
      id: 'codex-dictator',
      name: 'Codex Boss',
      harness: 'codex',
      preferenceNote: 'Act as dictator',
      isDictator: true
    })
    expect(getDictatorSlot(slots)?.id).toBe('codex-dictator')
    expect(slots.filter((s) => s.isDictator)).toHaveLength(1)
  })

  it('promotes the first remaining slot if the current dictator is removed and deduplicates IDs', () => {
    const normalized = normalizeAgentSlots([
      {
        id: 'dup',
        name: 'First',
        harness: 'agy',
        preferenceNote: 'a',
        isDictator: true
      },
      {
        id: 'dup',
        name: 'Duplicate',
        harness: 'claude',
        preferenceNote: 'b',
        isDictator: true
      },
      {
        id: 'second',
        name: 'Second',
        harness: 'codex',
        preferenceNote: 'c',
        isDictator: true
      }
    ])
    expect(normalized).toHaveLength(2)
    expect(normalized.filter((s) => s.isDictator).map((s) => s.id)).toEqual(['dup'])

    const afterRemove = removeAgentSlot(normalized, 'dup')
    expect(afterRemove.map((s) => ({ id: s.id, isDictator: s.isDictator }))).toEqual([
      { id: 'second', isDictator: true }
    ])
  })

  it('deduplicates duplicate slot IDs in setDictatorSlot so exactly one dictator exists', () => {
    const duplicated: AgentSlot[] = [
      {
        id: 'dup',
        name: 'First',
        harness: 'agy',
        preferenceNote: 'a',
        isDictator: false
      },
      {
        id: 'dup',
        name: 'Duplicate',
        harness: 'claude',
        preferenceNote: 'b',
        isDictator: false
      },
      {
        id: 'other',
        name: 'Other',
        harness: 'codex',
        preferenceNote: 'c',
        isDictator: true
      }
    ]
    const updated = setDictatorSlot(duplicated, 'dup')
    expect(updated).toHaveLength(2)
    expect(updated.filter((s) => s.isDictator).map((s) => s.id)).toEqual(['dup'])
  })

  it('maps first-batch harnesses cleanly to Orca agent IDs and formats dictator brief', () => {
    expect(toOrcaAgentId('agy')).toBe('antigravity')
    expect(toOrcaAgentId('claude')).toBe('claude')
    expect(toOrcaAgentId('codex')).toBe('codex')
    expect(fromOrcaAgentId('antigravity')).toBe('agy')
    expect(fromOrcaAgentId('unknown-agent')).toBeNull()

    const brief = formatAgentSlotsBriefForDictator(DEFAULT_AGENT_SLOTS)
    expect(brief).toContain('agy-dictator')
    expect(brief).toContain('claude-executor')
    expect(brief).toContain('codex-auditor')
    expect(getWorkerSlots(DEFAULT_AGENT_SLOTS)).toHaveLength(2)
  })
})
