import type { AgentSlotRole, NormalizedAgentSlot } from './agent-slots'

export type BuiltInRoleCopy = {
  name: string
  responsibilities: string
}

export type BuiltInSlotRoleDefaults = {
  leader: BuiltInRoleCopy
  worker: BuiltInRoleCopy
}

type LegacySlotMigration = {
  legacyName: string
  legacyNote: string
  roleDefaults: BuiltInSlotRoleDefaults
}

const AGY_WORKER_COPY: BuiltInRoleCopy = {
  name: '通用一线员工',
  responsibilities:
    '作为 Layer 2 一线员工：负责按 Leader 派发完成需求调研、方案设计与跨模块协作执行。'
}

const CLAUDE_LEADER_COPY: BuiltInRoleCopy = {
  name: '全栈 Leader',
  responsibilities:
    '作为项目唯一 Layer 1 Leader（全栈主控）：与用户沟通需求、拆分任务，并按一线员工的能力与职责通过 Sunshine 编排直接派活、跟踪进度与验收交付物。'
}

const CODEX_LEADER_COPY: BuiltInRoleCopy = {
  name: '审计 Leader',
  responsibilities:
    '作为项目唯一 Layer 1 Leader（质量主控）：与用户沟通需求、拆分任务，并统筹一线员工把控边界质量、缺陷复现与交付验收。'
}

export function buildBuiltInSlotRoleDefaults(
  defaults: readonly NormalizedAgentSlot[]
): ReadonlyMap<string, BuiltInSlotRoleDefaults> {
  const agyDefaults: BuiltInSlotRoleDefaults = {
    leader: { name: defaults[0].name, responsibilities: defaults[0].responsibilities },
    worker: AGY_WORKER_COPY
  }
  const claudeDefaults: BuiltInSlotRoleDefaults = {
    leader: CLAUDE_LEADER_COPY,
    worker: { name: defaults[1].name, responsibilities: defaults[1].responsibilities }
  }
  const codexDefaults: BuiltInSlotRoleDefaults = {
    leader: CODEX_LEADER_COPY,
    worker: { name: defaults[2].name, responsibilities: defaults[2].responsibilities }
  }
  return new Map<string, BuiltInSlotRoleDefaults>([
    ['agy-leader', agyDefaults],
    ['agy-dictator', agyDefaults],
    ['claude-engineer', claudeDefaults],
    ['claude-executor', claudeDefaults],
    ['codex-auditor', codexDefaults]
  ])
}

export function buildLegacyDefaultSlotMigrations(
  roleDefaultsById: ReadonlyMap<string, BuiltInSlotRoleDefaults>
): ReadonlyMap<string, LegacySlotMigration> {
  return new Map<string, LegacySlotMigration>([
    [
      'agy-dictator',
      {
        legacyName: 'AGY 独裁者',
        legacyNote:
          '作为全局唯一 Layer 1 独裁者与主沟通入口：平时陪用户发散沟通与拆解目标，干活时直连统筹所有一线节点并逐棒验收交付物。',
        roleDefaults: roleDefaultsById.get('agy-dictator')!
      }
    ],
    [
      'claude-executor',
      {
        legacyName: 'Claude Code 执行位',
        legacyNote: '作为 Layer 2 一线执行节点：专门负责核心功能开发、代码重构与本地实现验证。',
        roleDefaults: roleDefaultsById.get('claude-executor')!
      }
    ],
    [
      'codex-auditor',
      {
        legacyName: 'Codex 审计位',
        legacyNote:
          '作为 Layer 2 一线审计节点：专门负责只读对抗审计、边界缺陷复现与回归爆炸半径核验。',
        roleDefaults: roleDefaultsById.get('codex-auditor')!
      }
    ]
  ])
}

export function migrateLegacyDefaultSlotCopy(
  slotId: string,
  name: string,
  responsibilities: string,
  role: AgentSlotRole,
  legacyMigrations: ReadonlyMap<string, LegacySlotMigration>
): BuiltInRoleCopy {
  const migration = legacyMigrations.get(slotId)
  const target = migration?.roleDefaults[role]
  if (!migration || !target) {
    return { name, responsibilities }
  }
  return {
    name: name === migration.legacyName ? target.name : name,
    responsibilities:
      responsibilities === migration.legacyNote ? target.responsibilities : responsibilities
  }
}

export function reconcileBuiltInRoleTransition(
  slot: NormalizedAgentSlot,
  previousRole: AgentSlotRole,
  nextRole: AgentSlotRole,
  roleDefaultsById: ReadonlyMap<string, BuiltInSlotRoleDefaults>
): NormalizedAgentSlot {
  if (previousRole === nextRole) {
    return slot
  }
  const entry = roleDefaultsById.get(slot.id)
  const fromCopy = entry?.[previousRole]
  const toCopy = entry?.[nextRole]
  const nextName = fromCopy && toCopy && slot.name === fromCopy.name ? toCopy.name : slot.name
  const nextResponsibilities =
    fromCopy && toCopy && slot.responsibilities === fromCopy.responsibilities
      ? toCopy.responsibilities
      : slot.responsibilities
  return {
    ...slot,
    name: nextName,
    role: nextRole,
    responsibilities: nextResponsibilities,
    preferenceNote: nextResponsibilities,
    isDictator: nextRole === 'leader'
  }
}
