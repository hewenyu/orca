import { z } from 'zod'
import {
  buildBuiltInSlotRoleDefaults,
  buildLegacyDefaultSlotMigrations,
  migrateLegacyDefaultSlotCopy,
  reconcileBuiltInRoleTransition
} from './legacy-default-slot-migrations'
import { PERSONAL_FIRST_BATCH_HARNESSES, type PersonalHarnessId } from './harness-catalog'

export {
  PERSONAL_FIRST_BATCH_HARNESSES,
  PERSONAL_HARNESS_CATALOG,
  fromOrcaAgentId,
  toOrcaAgentId,
  type PersonalHarnessId,
  type PersonalHarnessMetadata
} from './harness-catalog'

export type AgentSlotRole = 'leader' | 'worker'

export const AgentSlotLaunchConfigSchema = z.object({
  model: z.string().max(120).optional(),
  modelLabel: z.string().max(120).optional(),
  effort: z.string().max(64).optional(),
  profileName: z.string().max(120).optional(),
  extraArgs: z.array(z.string().max(240)).max(32).optional()
})

export type AgentSlotLaunchConfig = z.infer<typeof AgentSlotLaunchConfigSchema>

export const AgentSlotRoleSchema = z.enum(['leader', 'worker'])

export const AgentSlotSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Slot ID may contain letters, digits, ".", "_", and "-"'),
  name: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => value.trim().length > 0, 'Slot name cannot be blank'),
  harness: z.enum(PERSONAL_FIRST_BATCH_HARNESSES),
  role: AgentSlotRoleSchema.optional(),
  launchConfig: AgentSlotLaunchConfigSchema.optional(),
  responsibilities: z.string().max(2000).optional(),
  preferenceNote: z.string().max(2000).optional(),
  isDictator: z.boolean().optional()
})

export type AgentSlotInput = z.input<typeof AgentSlotSchema>

export type AgentSlot = {
  id: string
  name: string
  harness: PersonalHarnessId
  role?: AgentSlotRole
  launchConfig?: AgentSlotLaunchConfig
  responsibilities?: string
  preferenceNote: string
  isDictator: boolean
}

export type NormalizedAgentSlot = {
  id: string
  name: string
  harness: PersonalHarnessId
  role: AgentSlotRole
  launchConfig?: AgentSlotLaunchConfig
  responsibilities: string
  preferenceNote: string
  isDictator: boolean
}

export type PersonalAgentSlotsSettings = {
  personalAgentSlots?: AgentSlot[]
}

const LEADER_DEFAULT_RESPONSIBILITIES =
  '作为项目唯一 Layer 1 Leader 与主沟通入口：与用户沟通需求、拆分任务，并按一线员工的能力与职责通过 Sunshine 编排直接派活、跟踪进度与验收交付物。'
const ENGINEER_DEFAULT_RESPONSIBILITIES =
  '作为 Layer 2 一线开发员工：负责功能实现、代码重构、缺陷修复与必要的本地验证。'
const AUDITOR_DEFAULT_RESPONSIBILITIES =
  '作为 Layer 2 一线审计员工：负责只读对抗审计、边界缺陷复现、不变量核验与回归风险评估。'

export const DEFAULT_AGENT_SLOTS: readonly NormalizedAgentSlot[] = [
  {
    id: 'agy-leader',
    name: '项目 Leader',
    harness: 'agy',
    role: 'leader',
    responsibilities: LEADER_DEFAULT_RESPONSIBILITIES,
    preferenceNote: LEADER_DEFAULT_RESPONSIBILITIES,
    isDictator: true
  },
  {
    id: 'claude-engineer',
    name: '全栈开发员工',
    harness: 'claude',
    role: 'worker',
    responsibilities: ENGINEER_DEFAULT_RESPONSIBILITIES,
    preferenceNote: ENGINEER_DEFAULT_RESPONSIBILITIES,
    isDictator: false
  },
  {
    id: 'codex-auditor',
    name: '代码审计员工',
    harness: 'codex',
    role: 'worker',
    responsibilities: AUDITOR_DEFAULT_RESPONSIBILITIES,
    preferenceNote: AUDITOR_DEFAULT_RESPONSIBILITIES,
    isDictator: false
  }
]

const LEGACY_DEFAULT_MODEL_LABELS = new Set(['harness default', 'default'])

export function normalizeSlotLaunchConfig(
  launchConfig: AgentSlotLaunchConfig | undefined
): AgentSlotLaunchConfig | undefined {
  if (!launchConfig) {
    return undefined
  }
  const model = launchConfig.model?.trim() || undefined
  const rawLabel = launchConfig.modelLabel?.trim() || undefined
  const modelLabel =
    rawLabel && (model || !LEGACY_DEFAULT_MODEL_LABELS.has(rawLabel.toLowerCase()))
      ? rawLabel
      : undefined
  const rawEffort = launchConfig.effort?.trim() || undefined
  const effort = rawEffort && rawEffort.toLowerCase() !== 'default' ? rawEffort : undefined
  const profileName = launchConfig.profileName?.trim() || undefined
  const extraArgs = launchConfig.extraArgs?.map((arg) => arg.trim()).filter((arg) => arg.length > 0)
  const normalized: AgentSlotLaunchConfig = {
    ...(model ? { model } : {}),
    ...(modelLabel ? { modelLabel } : {}),
    ...(effort ? { effort } : {}),
    ...(profileName ? { profileName } : {}),
    ...(extraArgs && extraArgs.length > 0 ? { extraArgs } : {})
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

export function cloneAgentSlot(slot: NormalizedAgentSlot): NormalizedAgentSlot {
  return {
    ...slot,
    ...(slot.launchConfig
      ? {
          launchConfig: {
            ...slot.launchConfig,
            ...(slot.launchConfig.extraArgs ? { extraArgs: [...slot.launchConfig.extraArgs] } : {})
          }
        }
      : {})
  }
}

const BUILT_IN_DEFAULTS = buildBuiltInSlotRoleDefaults(DEFAULT_AGENT_SLOTS)
const LEGACY_MIGRATIONS = buildLegacyDefaultSlotMigrations(BUILT_IN_DEFAULTS)
const transitionRole = (s: NormalizedAgentSlot, from: AgentSlotRole, to: AgentSlotRole) =>
  reconcileBuiltInRoleTransition(s, from, to, BUILT_IN_DEFAULTS)

export function normalizeSingleAgentSlot(
  parsed: z.output<typeof AgentSlotSchema>,
  previous?: NormalizedAgentSlot
): NormalizedAgentSlot {
  const role: AgentSlotRole = previous
    ? parsed.role !== undefined && parsed.role !== previous.role
      ? parsed.role
      : parsed.isDictator !== undefined && parsed.isDictator !== previous.isDictator
        ? parsed.isDictator
          ? 'leader'
          : 'worker'
        : (parsed.role ?? (parsed.isDictator ? 'leader' : 'worker'))
    : (parsed.role ?? (parsed.isDictator ? 'leader' : 'worker'))

  const rawResponsibilities: string = previous
    ? parsed.responsibilities !== undefined && parsed.responsibilities !== previous.responsibilities
      ? parsed.responsibilities
      : parsed.preferenceNote !== undefined && parsed.preferenceNote !== previous.preferenceNote
        ? parsed.preferenceNote
        : (parsed.responsibilities ?? parsed.preferenceNote ?? '')
    : (parsed.responsibilities ?? parsed.preferenceNote ?? '')

  const migrated = !previous
    ? migrateLegacyDefaultSlotCopy(
        parsed.id,
        parsed.name,
        rawResponsibilities,
        role,
        LEGACY_MIGRATIONS
      )
    : { name: parsed.name, responsibilities: rawResponsibilities }

  const launchConfig = normalizeSlotLaunchConfig(parsed.launchConfig)
  return {
    id: parsed.id,
    name: migrated.name,
    harness: parsed.harness,
    role,
    ...(launchConfig ? { launchConfig } : {}),
    responsibilities: migrated.responsibilities,
    preferenceNote: migrated.responsibilities,
    isDictator: role === 'leader'
  }
}

export function normalizeAgentSlots(input: unknown): NormalizedAgentSlot[] {
  if (!Array.isArray(input)) {
    return DEFAULT_AGENT_SLOTS.map(cloneAgentSlot)
  }
  const seen = new Set<string>()
  const valid: NormalizedAgentSlot[] = []
  for (const item of input) {
    const parsed = AgentSlotSchema.safeParse(item)
    if (!parsed.success || seen.has(parsed.data.id)) {
      continue
    }
    seen.add(parsed.data.id)
    valid.push(normalizeSingleAgentSlot(parsed.data))
  }
  if (valid.length === 0) {
    return DEFAULT_AGENT_SLOTS.map(cloneAgentSlot)
  }
  let foundLeader = false
  const enforced = valid.map((slot) => {
    if (slot.role === 'leader' && !foundLeader) {
      foundLeader = true
      return slot.isDictator ? slot : { ...slot, isDictator: true }
    }
    if (slot.role === 'leader') {
      return transitionRole(slot, 'leader', 'worker')
    }
    return slot.isDictator ? { ...slot, isDictator: false } : slot
  })
  if (!foundLeader) {
    enforced[0] = transitionRole(enforced[0], 'worker', 'leader')
  }
  return enforced
}

export function getLeaderSlot(slots: readonly AgentSlotInput[]): NormalizedAgentSlot | null {
  const normalized = normalizeAgentSlots(slots)
  return normalized.find((slot) => slot.role === 'leader') ?? normalized[0] ?? null
}

export const getDictatorSlot = getLeaderSlot

export function getWorkerSlots(slots: readonly AgentSlotInput[]): NormalizedAgentSlot[] {
  const normalized = normalizeAgentSlots(slots)
  const leader = getLeaderSlot(normalized)
  return leader ? normalized.filter((slot) => slot.id !== leader.id) : []
}

export function upsertAgentSlot(
  slots: readonly AgentSlotInput[],
  nextSlot: AgentSlotInput
): NormalizedAgentSlot[] {
  const existing = normalizeAgentSlots(slots)
  const parsed = AgentSlotSchema.parse(nextSlot)
  const previous = existing.find((slot) => slot.id === parsed.id)
  const rawResolved = normalizeSingleAgentSlot(parsed, previous)
  const resolved = previous
    ? transitionRole(rawResolved, previous.role, rawResolved.role)
    : rawResolved
  const merged = previous
    ? existing.map((slot) => (slot.id === resolved.id ? resolved : slot))
    : [...existing, resolved]
  if (resolved.role === 'leader') {
    return normalizeAgentSlots(
      merged.map((s) =>
        s.id === resolved.id || s.role === 'worker' ? s : transitionRole(s, s.role, 'worker')
      )
    )
  }
  return normalizeAgentSlots(merged)
}

export function safeUpsertAgentSlot(
  slots: readonly AgentSlotInput[],
  nextSlot: AgentSlotInput
): { ok: true; slots: NormalizedAgentSlot[] } | { ok: false; error: string } {
  const parsed = AgentSlotSchema.safeParse(nextSlot)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid agent slot.' }
  }
  return { ok: true, slots: upsertAgentSlot(slots, parsed.data) }
}

export function setLeaderSlot(
  slots: readonly AgentSlotInput[],
  slotId: string
): NormalizedAgentSlot[] {
  const normalized = normalizeAgentSlots(slots)
  if (!normalized.some((slot) => slot.id === slotId)) {
    throw new Error(`Agent slot not found: ${slotId}`)
  }
  return normalizeAgentSlots(
    normalized.map((s) => transitionRole(s, s.role, s.id === slotId ? 'leader' : 'worker'))
  )
}

export const setDictatorSlot = setLeaderSlot

export function removeAgentSlot(
  slots: readonly AgentSlotInput[],
  slotId: string
): NormalizedAgentSlot[] {
  const normalized = normalizeAgentSlots(slots)
  if (normalized.length <= 1) {
    return normalized
  }
  const remaining = normalized.filter((slot) => slot.id !== slotId)
  return remaining.length === 0 ? normalized : normalizeAgentSlots(remaining)
}

export {
  formatAgentSlotsBriefForDictator,
  formatAgentSlotsBriefForLeader,
  formatSlotDispatchHint
} from './leader-roster-brief'
