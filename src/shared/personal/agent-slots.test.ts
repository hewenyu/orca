import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AGENT_SLOTS,
  formatAgentSlotsBriefForLeader,
  fromOrcaAgentId,
  getLeaderSlot,
  getWorkerSlots,
  normalizeAgentSlots,
  removeAgentSlot,
  setLeaderSlot,
  toOrcaAgentId,
  upsertAgentSlot,
  type AgentSlotInput
} from './agent-slots'

describe('Agent Slots and strictly 1 Leader invariants', () => {
  it('provides clean default Leader + Frontline Worker slots with omitted (harness default) models', () => {
    expect(
      DEFAULT_AGENT_SLOTS.map((s) => ({ id: s.id, role: s.role, harness: s.harness }))
    ).toEqual([
      { id: 'agy-leader', role: 'leader', harness: 'agy' },
      { id: 'claude-engineer', role: 'worker', harness: 'claude' },
      { id: 'codex-auditor', role: 'worker', harness: 'codex' }
    ])
    for (const slot of DEFAULT_AGENT_SLOTS) {
      expect(slot.launchConfig?.model).toBeUndefined()
      expect(slot.launchConfig?.modelLabel).toBeUndefined()
      expect(slot.isDictator).toBe(slot.role === 'leader')
      expect(slot.responsibilities).toBe(slot.preferenceNote)
    }
  })

  it('supports multiple slots on the same harness while enforcing strictly 1 Leader', () => {
    const claudeImpl: AgentSlotInput = {
      id: 'claude-impl',
      name: 'Claude 核心开发',
      harness: 'claude',
      role: 'worker',
      launchConfig: { model: 'opus', extraArgs: ['--profile', 'impl'] },
      responsibilities: 'Heavy implementation work'
    }
    const claudeReview: AgentSlotInput = {
      id: 'claude-review',
      name: 'Claude 文档复核',
      harness: 'claude',
      role: 'worker',
      launchConfig: { model: 'sonnet' },
      responsibilities: 'Fast doc and diff checks'
    }

    let slots = normalizeAgentSlots(DEFAULT_AGENT_SLOTS)
    slots = upsertAgentSlot(slots, claudeImpl)
    slots = upsertAgentSlot(slots, claudeReview)

    expect(slots.filter((s) => s.harness === 'claude')).toHaveLength(3)
    expect(slots.filter((s) => s.role === 'leader')).toHaveLength(1)
    expect(slots.filter((s) => s.isDictator)).toHaveLength(1)
    expect(getLeaderSlot(slots)?.id).toBe('agy-leader')
  })

  it('demotes the previous Leader when switching or upserting a new Leader slot and clarifies untouched default copy', () => {
    let slots = normalizeAgentSlots(DEFAULT_AGENT_SLOTS)
    slots = setLeaderSlot(slots, 'claude-engineer')
    expect(getLeaderSlot(slots)).toMatchObject({
      id: 'claude-engineer',
      name: '全栈 Leader',
      role: 'leader'
    })
    expect(getLeaderSlot(slots)?.responsibilities).toContain('Layer 1 Leader')
    expect(getLeaderSlot(slots)?.responsibilities).not.toContain('Layer 2')
    expect(slots.filter((s) => s.role === 'leader')).toHaveLength(1)
    const demotedDefault = slots.find((s) => s.id === 'agy-leader')
    expect(demotedDefault?.name).toBe('通用一线员工')
    expect(demotedDefault?.responsibilities).not.toContain('唯一 Layer 1 Leader')

    // Re-promoting untouched demoted default restores both built-in defaults.
    slots = setLeaderSlot(slots, 'agy-leader')
    expect(getLeaderSlot(slots)?.name).toBe('项目 Leader')
    expect(getLeaderSlot(slots)?.responsibilities).toContain('Layer 1 Leader')
    expect(slots.find((s) => s.id === 'claude-engineer')).toMatchObject({
      name: '全栈开发员工',
      role: 'worker'
    })
    expect(slots.find((s) => s.id === 'claude-engineer')?.responsibilities).toContain('Layer 2')

    // Editing only the Leader never rewrites an unrelated worker even if named '项目 Leader'.
    slots = upsertAgentSlot(slots, {
      id: 'custom-worker-named-leader',
      name: '项目 Leader',
      harness: 'claude',
      role: 'worker',
      responsibilities: 'Custom worker note'
    })
    slots = upsertAgentSlot(slots, {
      ...getLeaderSlot(slots)!,
      name: '我的自定义架构师',
      responsibilities: '负责架构评审'
    })
    expect(slots.find((s) => s.id === 'custom-worker-named-leader')).toMatchObject({
      name: '项目 Leader',
      role: 'worker',
      responsibilities: 'Custom worker note'
    })

    // Custom user-edited Leader copy is preserved on demotion.
    slots = upsertAgentSlot(slots, {
      id: 'codex-leader',
      name: 'Codex Leader',
      harness: 'codex',
      role: 'leader',
      responsibilities: 'Act as project Leader'
    })
    expect(getLeaderSlot(slots)?.id).toBe('codex-leader')
    expect(slots.find((s) => s.id === 'agy-leader')).toMatchObject({
      role: 'worker',
      name: '我的自定义架构师',
      responsibilities: '负责架构评审'
    })
    expect(slots.filter((s) => s.role === 'leader')).toHaveLength(1)
    expect(slots.filter((s) => s.isDictator)).toHaveLength(1)
  })

  it('promotes the first remaining worker when Leader is deleted, never allows 0 slots, and deduplicates IDs', () => {
    const normalized = normalizeAgentSlots([
      {
        id: 'dup',
        name: 'First',
        harness: 'agy',
        role: 'leader',
        responsibilities: 'a'
      },
      {
        id: 'dup',
        name: 'Duplicate',
        harness: 'claude',
        role: 'leader',
        responsibilities: 'b'
      },
      {
        id: 'second',
        name: 'Second',
        harness: 'codex',
        role: 'leader',
        responsibilities: 'c'
      }
    ])
    expect(normalized).toHaveLength(2)
    expect(normalized.filter((s) => s.role === 'leader').map((s) => s.id)).toEqual(['dup'])

    const afterRemoveLeader = removeAgentSlot(normalized, 'dup')
    expect(
      afterRemoveLeader.map((s) => ({ id: s.id, role: s.role, isDictator: s.isDictator }))
    ).toEqual([{ id: 'second', role: 'leader', isDictator: true }])

    // Removing the last remaining slot is refused so 0 slots can never occur.
    const afterRemoveLast = removeAgentSlot(afterRemoveLeader, 'second')
    expect(afterRemoveLast).toHaveLength(1)
    expect(afterRemoveLast[0].id).toBe('second')
    expect(afterRemoveLast[0].role).toBe('leader')

    // Empty/corrupt persisted arrays fall back to defaults with strictly 1 Leader.
    const fromEmpty = normalizeAgentSlots([])
    expect(fromEmpty).toHaveLength(DEFAULT_AGENT_SLOTS.length)
    expect(fromEmpty.filter((s) => s.role === 'leader')).toHaveLength(1)
  })

  it('migrates legacy isDictator, preferenceNote, Harness Default modelLabel, and trims blank models to undefined', () => {
    const migrated = normalizeAgentSlots([
      {
        id: 'legacy-boss',
        name: 'Legacy Boss',
        harness: 'agy',
        launchConfig: { model: '   ', modelLabel: 'Harness Default' },
        preferenceNote: 'Coordinate everything',
        isDictator: true
      },
      {
        id: 'legacy-dev',
        name: 'Legacy Dev',
        harness: 'claude',
        launchConfig: { model: '  opus  ' },
        preferenceNote: 'Write backend code',
        isDictator: false
      }
    ])

    expect(migrated[0]).toMatchObject({
      id: 'legacy-boss',
      role: 'leader',
      isDictator: true,
      responsibilities: 'Coordinate everything',
      preferenceNote: 'Coordinate everything'
    })
    expect(migrated[0].launchConfig).toBeUndefined()

    expect(migrated[1]).toMatchObject({
      id: 'legacy-dev',
      role: 'worker',
      isDictator: false,
      responsibilities: 'Write backend code',
      preferenceNote: 'Write backend code',
      launchConfig: { model: 'opus' }
    })
  })

  it('maps harness ids to Orca agent ids and formats Leader brief without legacy dictator wording', () => {
    expect(toOrcaAgentId('agy')).toBe('antigravity')
    expect(toOrcaAgentId('claude')).toBe('claude')
    expect(toOrcaAgentId('codex')).toBe('codex')
    expect(fromOrcaAgentId('antigravity')).toBe('agy')
    expect(fromOrcaAgentId('unknown-agent')).toBeNull()

    const customSlots = upsertAgentSlot(DEFAULT_AGENT_SLOTS, {
      id: 'claude-engineer',
      name: '全栈开发员工',
      harness: 'claude',
      role: 'worker',
      launchConfig: { model: 'opus' },
      responsibilities: '负责复杂架构与核心代码开发'
    })
    const brief = formatAgentSlotsBriefForLeader(customSlots, { source: 'global' })
    expect(brief).toContain('agy-leader')
    expect(brief).toContain('claude-engineer')
    expect(brief).toContain('codex-auditor')
    expect(brief).toContain('--agent claude --model opus')
    expect(brief).toContain('默认模型（不传 `--model`）')
    expect(brief).toContain('负责复杂架构与核心代码开发')
    expect(brief).not.toContain('独裁者')
    expect(getWorkerSlots(DEFAULT_AGENT_SLOTS)).toHaveLength(2)
  })

  it('migrates exact HEAD default slot names/notes and preserves custom names like constructor safely', () => {
    const migrated = normalizeAgentSlots([
      {
        id: 'agy-dictator',
        name: 'AGY 独裁者',
        harness: 'agy',
        launchConfig: { modelLabel: 'Harness Default' },
        preferenceNote:
          '作为全局唯一 Layer 1 独裁者与主沟通入口：平时陪用户发散沟通与拆解目标，干活时直连统筹所有一线节点并逐棒验收交付物。',
        isDictator: true
      },
      {
        id: 'claude-executor',
        name: 'Claude Code 执行位',
        harness: 'claude',
        launchConfig: { modelLabel: 'Harness Default' },
        preferenceNote: '作为 Layer 2 一线执行节点：专门负责核心功能开发、代码重构与本地实现验证。',
        isDictator: false
      },
      {
        id: 'codex-auditor',
        name: 'Codex 审计位',
        harness: 'codex',
        launchConfig: { modelLabel: 'Harness Default' },
        preferenceNote:
          '作为 Layer 2 一线审计节点：专门负责只读对抗审计、边界缺陷复现与回归爆炸半径核验。',
        isDictator: false
      },
      {
        id: 'agy-dictator-custom',
        name: 'constructor',
        harness: 'claude',
        preferenceNote: 'custom worker',
        isDictator: false
      }
    ])
    expect(migrated[0].name).toBe('项目 Leader')
    expect(migrated[0].responsibilities).not.toContain('独裁者')
    expect(migrated[1].name).toBe('全栈开发员工')
    expect(migrated[2].name).toBe('代码审计员工')
    expect(migrated[3].name).toBe('constructor')
    expect(typeof migrated[3].name).toBe('string')

    // Migrating a HEAD roster where claude-executor was promoted to dictator aligns both roles.
    const migratedSwapped = normalizeAgentSlots([
      {
        id: 'agy-dictator',
        name: 'AGY 独裁者',
        harness: 'agy',
        preferenceNote:
          '作为全局唯一 Layer 1 独裁者与主沟通入口：平时陪用户发散沟通与拆解目标，干活时直连统筹所有一线节点并逐棒验收交付物。',
        isDictator: false
      },
      {
        id: 'claude-executor',
        name: 'Claude Code 执行位',
        harness: 'claude',
        preferenceNote: '作为 Layer 2 一线执行节点：专门负责核心功能开发、代码重构与本地实现验证。',
        isDictator: true
      }
    ])
    expect(migratedSwapped[0]).toMatchObject({
      id: 'agy-dictator',
      name: '通用一线员工',
      role: 'worker'
    })
    expect(migratedSwapped[0].responsibilities).toContain('Layer 2')
    expect(migratedSwapped[1]).toMatchObject({
      id: 'claude-executor',
      name: '全栈 Leader',
      role: 'leader'
    })
    expect(migratedSwapped[1].responsibilities).toContain('Layer 1 Leader')
    expect(migratedSwapped[1].responsibilities).not.toContain('Layer 2')
  })

  it('normalizes effort with or without model, drops blank/default effort, and formats Leader brief with --effort', () => {
    const slots = normalizeAgentSlots([
      {
        id: 'agy-leader',
        name: '项目 Leader',
        harness: 'agy',
        role: 'leader',
        launchConfig: { effort: '  xhigh  ' },
        responsibilities: '统筹项目'
      },
      {
        id: 'claude-impl',
        name: '核心开发员工',
        harness: 'claude',
        role: 'worker',
        launchConfig: { model: 'opus', effort: 'high' },
        responsibilities: '复杂重构'
      },
      {
        id: 'codex-audit',
        name: '代码审计员工',
        harness: 'codex',
        role: 'worker',
        launchConfig: { effort: 'default' },
        responsibilities: '只读审计'
      }
    ])

    expect(slots[0].launchConfig).toEqual({ effort: 'xhigh' })
    expect(slots[1].launchConfig).toEqual({ model: 'opus', effort: 'high' })
    expect(slots[2].launchConfig).toBeUndefined()

    const brief = formatAgentSlotsBriefForLeader(slots, { source: 'global' })
    expect(brief).toContain('，思考强度: `xhigh`')
    expect(brief).toContain('，思考强度: `high`')
    expect(brief).toContain('--agent claude --model opus --effort high')
    expect(brief).not.toContain('--effort default')

    const effortOnlyWorker = upsertAgentSlot(slots, {
      id: 'codex-audit',
      name: '代码审计员工',
      harness: 'codex',
      role: 'worker',
      launchConfig: { effort: 'xhigh' },
      responsibilities: '只读审计'
    })
    const briefEffortOnly = formatAgentSlotsBriefForLeader(effortOnlyWorker, { source: 'global' })
    expect(briefEffortOnly).toContain('--agent codex --effort xhigh --spec')
  })
})
