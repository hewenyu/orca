import { z } from 'zod'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'

export const PERSONAL_FIRST_BATCH_HARNESSES = ['agy', 'claude', 'codex'] as const
export type PersonalHarnessId = (typeof PERSONAL_FIRST_BATCH_HARNESSES)[number]

export type PersonalHarnessMetadata = {
  id: PersonalHarnessId
  displayName: string
  orcaAgentId: Extract<TuiAgent, 'antigravity' | 'claude' | 'codex'>
  cliCommand: string
}

export const PERSONAL_HARNESS_CATALOG: Readonly<
  Record<PersonalHarnessId, PersonalHarnessMetadata>
> = {
  agy: {
    id: 'agy',
    displayName: 'AGY (Antigravity)',
    orcaAgentId: 'antigravity',
    cliCommand: 'agy'
  },
  claude: {
    id: 'claude',
    displayName: 'Claude Code',
    orcaAgentId: 'claude',
    cliCommand: 'claude'
  },
  codex: {
    id: 'codex',
    displayName: 'Codex',
    orcaAgentId: 'codex',
    cliCommand: 'codex'
  }
}

export const AgentSlotLaunchConfigSchema = z.object({
  modelLabel: z.string().max(120).optional(),
  profileName: z.string().max(120).optional(),
  extraArgs: z.array(z.string().max(240)).max(32).optional()
})

export type AgentSlotLaunchConfig = z.infer<typeof AgentSlotLaunchConfigSchema>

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
  launchConfig: AgentSlotLaunchConfigSchema.optional(),
  preferenceNote: z.string().max(2000),
  isDictator: z.boolean()
})

export type AgentSlot = z.infer<typeof AgentSlotSchema>

export type PersonalAgentSlotsSettings = {
  personalAgentSlots?: AgentSlot[]
}

export const DEFAULT_AGENT_SLOTS: readonly AgentSlot[] = [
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
  }
]

export function toOrcaAgentId(
  harness: PersonalHarnessId
): Extract<TuiAgent, 'antigravity' | 'claude' | 'codex'> {
  return PERSONAL_HARNESS_CATALOG[harness].orcaAgentId
}

export function fromOrcaAgentId(agentId: string): PersonalHarnessId | null {
  if (agentId === 'antigravity' || agentId === 'agy') {
    return 'agy'
  }
  if (agentId === 'claude') {
    return 'claude'
  }
  if (agentId === 'codex') {
    return 'codex'
  }
  return null
}

/**
 * Normalizes agent slots while guaranteeing:
 * 1. Every slot has a unique valid ID and a first-batch harness (`agy` | `claude` | `codex`).
 * 2. At most ONE slot has `isDictator === true` (if none are marked and list is non-empty, promotes the first).
 */
export function normalizeAgentSlots(input: unknown): AgentSlot[] {
  if (!Array.isArray(input)) {
    return DEFAULT_AGENT_SLOTS.map((slot) => ({
      ...slot,
      ...(slot.launchConfig ? { launchConfig: { ...slot.launchConfig } } : {})
    }))
  }

  const seen = new Set<string>()
  const valid: AgentSlot[] = []
  for (const item of input) {
    const parsed = AgentSlotSchema.safeParse(item)
    if (!parsed.success) {
      continue
    }
    if (seen.has(parsed.data.id)) {
      continue
    }
    seen.add(parsed.data.id)
    valid.push({
      ...parsed.data,
      preferenceNote: parsed.data.preferenceNote
    })
  }

  if (valid.length === 0) {
    return []
  }

  let foundDictator = false
  const enforced = valid.map((slot) => {
    if (slot.isDictator && !foundDictator) {
      foundDictator = true
      return slot
    }
    return slot.isDictator ? { ...slot, isDictator: false } : slot
  })

  if (!foundDictator) {
    enforced[0] = { ...enforced[0], isDictator: true }
  }
  return enforced
}

export function getDictatorSlot(slots: readonly AgentSlot[]): AgentSlot | null {
  return slots.find((slot) => slot.isDictator) ?? slots[0] ?? null
}

export function getWorkerSlots(slots: readonly AgentSlot[]): AgentSlot[] {
  const dictator = getDictatorSlot(slots)
  if (!dictator) {
    return []
  }
  return slots.filter((slot) => slot.id !== dictator.id)
}

export function upsertAgentSlot(slots: readonly AgentSlot[], nextSlot: AgentSlot): AgentSlot[] {
  const parsed = AgentSlotSchema.parse(nextSlot)
  const exists = slots.some((slot) => slot.id === parsed.id)
  const merged = exists
    ? slots.map((slot) => (slot.id === parsed.id ? parsed : slot))
    : [...slots, parsed]
  if (parsed.isDictator) {
    return normalizeAgentSlots(
      merged.map((slot) => ({ ...slot, isDictator: slot.id === parsed.id }))
    )
  }
  return normalizeAgentSlots(merged)
}

export function safeUpsertAgentSlot(
  slots: readonly AgentSlot[],
  nextSlot: AgentSlot
): { ok: true; slots: AgentSlot[] } | { ok: false; error: string } {
  const parsed = AgentSlotSchema.safeParse(nextSlot)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid agent slot.' }
  }
  return { ok: true, slots: upsertAgentSlot(slots, parsed.data) }
}

export function setDictatorSlot(slots: readonly AgentSlot[], slotId: string): AgentSlot[] {
  if (!slots.some((slot) => slot.id === slotId)) {
    throw new Error(`Agent slot not found: ${slotId}`)
  }
  return slots.map((slot) => ({
    ...slot,
    isDictator: slot.id === slotId
  }))
}

export function removeAgentSlot(slots: readonly AgentSlot[], slotId: string): AgentSlot[] {
  const remaining = slots.filter((slot) => slot.id !== slotId)
  return normalizeAgentSlots(remaining)
}

/** Formats all configured Agent Slots and user preference notes for Layer 1 Dictator prompt injection. */
export function formatAgentSlotsBriefForDictator(slots: readonly AgentSlot[]): string {
  const normalized = normalizeAgentSlots(slots)
  const dictator = getDictatorSlot(normalized)
  const workers = getWorkerSlots(normalized)
  const lines: string[] = [
    '## Orca Personal Agent Slots & User Preferences (Strict Two-Layer Topology)',
    ''
  ]
  if (dictator) {
    const model = dictator.launchConfig?.modelLabel ? ` [${dictator.launchConfig.modelLabel}]` : ''
    const args = dictator.launchConfig?.extraArgs?.length
      ? ` args=(${dictator.launchConfig.extraArgs.join(' ')})`
      : ''
    lines.push(
      `- **Layer 1 Sole Dictator:** \`${dictator.id}\` — ${dictator.name} (${PERSONAL_HARNESS_CATALOG[dictator.harness].displayName}, harness: \`${dictator.harness}\`, orca agent: \`${toOrcaAgentId(dictator.harness)}\`${model}${args})`
    )
    lines.push(
      '  - Same-harness multi-instance: You may also dispatch this Dictator slot/harness as an independent Layer 2 worker instance with its own isolated session and role context.'
    )
    if (dictator.preferenceNote) {
      lines.push(`  - User preference: ${dictator.preferenceNote}`)
    }
  }
  lines.push(
    '- **Layer 2 Frontline Worker Slots (direct dictator dispatch only; no Orca L2<->L2 chat or L3 nesting; harness-native internal subagents allowed):**'
  )
  if (workers.length === 0) {
    lines.push(
      '  - (No separate Layer 2 worker slots configured; you may dispatch independent Layer 2 instances using the Dictator slot/harness above.)'
    )
  } else {
    for (const worker of workers) {
      const model = worker.launchConfig?.modelLabel ? ` [${worker.launchConfig.modelLabel}]` : ''
      const args = worker.launchConfig?.extraArgs?.length
        ? ` args=(${worker.launchConfig.extraArgs.join(' ')})`
        : ''
      lines.push(
        `  - \`${worker.id}\` — ${worker.name} (harness: \`${worker.harness}\`, orca agent: \`${toOrcaAgentId(worker.harness)}\`${model}${args})`
      )
      if (worker.preferenceNote) {
        lines.push(`    - User preference: ${worker.preferenceNote}`)
      }
    }
  }
  return lines.join('\n')
}
