import { z } from 'zod'
import {
  DEFAULT_AGENT_SLOTS,
  cloneAgentSlot,
  normalizeAgentSlots,
  type AgentSlotInput,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from './agent-slots'

export const REPO_ORCHESTRATION_LEGACY_SCHEMA_VERSION = 1 as const

export const WorkerRoleBindingSchema = z.object({
  roleId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  slotId: z.string().trim().min(1).max(64),
  responsibility: z.string().trim().min(1).max(1000)
})

export type WorkerRoleBinding = z.infer<typeof WorkerRoleBindingSchema>

export const RepoWorkflowStepSchema = z.object({
  stepId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  title: z.string().trim().min(1).max(120),
  slotId: z.string().trim().min(1).max(64).optional(),
  roleId: z.string().trim().min(1).max(64).optional(),
  objective: z.string().trim().min(1).max(2000),
  acceptanceCriteria: z.string().trim().min(1).max(1000).optional(),
  dictatorAcceptanceCriteria: z.string().trim().min(1).max(1000).optional()
})

export type RepoWorkflowStep = z.infer<typeof RepoWorkflowStepSchema>
export const WorkflowBatonStepSchema = RepoWorkflowStepSchema
export type WorkflowBatonStep = RepoWorkflowStep

export const RepoOrchestrationConfigV1Schema = z
  .object({
    schemaVersion: z.literal(REPO_ORCHESTRATION_LEGACY_SCHEMA_VERSION),
    revision: z.number().int().min(1),
    updatedAt: z.string().min(1),
    dictatorSlotId: z.string().trim().min(1).max(64),
    workerBindings: z.array(WorkerRoleBindingSchema).min(1).max(32),
    workflow: z.array(RepoWorkflowStepSchema).min(1).max(64)
  })
  .superRefine((config, ctx) => {
    const roleIds = new Set<string>()
    for (let i = 0; i < config.workerBindings.length; i++) {
      const binding = config.workerBindings[i]
      if (roleIds.has(binding.roleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['workerBindings', i, 'roleId'],
          message: `Duplicate Layer 2 roleId "${binding.roleId}".`
        })
      }
      roleIds.add(binding.roleId)
    }

    const stepIds = new Set<string>()
    for (let i = 0; i < config.workflow.length; i++) {
      const step = config.workflow[i]
      if (stepIds.has(step.stepId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['workflow', i, 'stepId'],
          message: `Duplicate workflow stepId "${step.stepId}".`
        })
      }
      stepIds.add(step.stepId)
      if (!step.roleId || !roleIds.has(step.roleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['workflow', i, 'roleId'],
          message: `Workflow step "${step.stepId}" references unknown Layer 2 roleId "${step.roleId ?? ''}".`
        })
      }
    }
  })

export type RepoOrchestrationConfigV1 = z.infer<typeof RepoOrchestrationConfigV1Schema>

const LEGACY_DEFAULT_SLOT_ID_ALIASES: Readonly<Record<string, string>> = {
  'agy-dictator': 'agy-leader',
  'claude-executor': 'claude-engineer'
}

function inferHarnessFromSlotId(slotId: string): PersonalHarnessId {
  const lower = slotId.toLowerCase()
  if (lower.includes('claude')) {
    return 'claude'
  }
  if (lower.includes('codex')) {
    return 'codex'
  }
  return 'agy'
}

function lookupSlotWithLegacyAlias(
  slotById: ReadonlyMap<string, NormalizedAgentSlot>,
  slotId: string
): NormalizedAgentSlot | undefined {
  const direct = slotById.get(slotId)
  if (direct) {
    return direct
  }
  const alias = LEGACY_DEFAULT_SLOT_ID_ALIASES[slotId]
  return alias ? slotById.get(alias) : undefined
}

export function upgradeLegacyV1RepoConfig(
  v1: RepoOrchestrationConfigV1,
  globalSlotsInput: readonly AgentSlotInput[] = DEFAULT_AGENT_SLOTS
): {
  schemaVersion: 2
  revision: number
  updatedAt: string
  slots: NormalizedAgentSlot[]
  workflow?: RepoWorkflowStep[]
} {
  const globalSlots = normalizeAgentSlots(globalSlotsInput)
  const globalById = new Map(globalSlots.map((slot) => [slot.id, slot]))

  const leaderSource = lookupSlotWithLegacyAlias(globalById, v1.dictatorSlotId)
  const leaderSlot: NormalizedAgentSlot = leaderSource
    ? {
        ...cloneAgentSlot(leaderSource),
        id: v1.dictatorSlotId,
        role: 'leader',
        isDictator: true
      }
    : {
        id: v1.dictatorSlotId,
        name: v1.dictatorSlotId,
        harness: inferHarnessFromSlotId(v1.dictatorSlotId),
        role: 'leader',
        responsibilities: DEFAULT_AGENT_SLOTS[0].responsibilities,
        preferenceNote: DEFAULT_AGENT_SLOTS[0].responsibilities,
        isDictator: true
      }

  const slots: NormalizedAgentSlot[] = [leaderSlot]
  const usedSlotIds = new Set<string>([leaderSlot.id])
  const slotIdByRoleId = new Map<string, string>()

  for (const binding of v1.workerBindings) {
    const source = lookupSlotWithLegacyAlias(globalById, binding.slotId)
    const targetId =
      binding.slotId === leaderSlot.id || usedSlotIds.has(binding.slotId)
        ? usedSlotIds.has(binding.roleId)
          ? `${binding.roleId}-worker`
          : binding.roleId
        : binding.slotId
    usedSlotIds.add(targetId)
    slotIdByRoleId.set(binding.roleId, targetId)

    const responsibilities = binding.responsibility || source?.responsibilities || ''
    slots.push({
      id: targetId,
      name: source && targetId === binding.slotId ? source.name : binding.roleId,
      harness: source?.harness ?? inferHarnessFromSlotId(binding.slotId),
      role: 'worker',
      ...(source?.launchConfig ? { launchConfig: { ...source.launchConfig } } : {}),
      responsibilities,
      preferenceNote: responsibilities,
      isDictator: false
    })
  }

  const normalizedSlots = normalizeAgentSlots(slots)
  const workflow: RepoWorkflowStep[] = v1.workflow.map((step) => {
    const acceptance = step.acceptanceCriteria ?? step.dictatorAcceptanceCriteria
    const resolvedSlotId =
      step.slotId ?? (step.roleId ? slotIdByRoleId.get(step.roleId) : undefined)
    return {
      stepId: step.stepId,
      title: step.title,
      ...(resolvedSlotId ? { slotId: resolvedSlotId } : {}),
      ...(step.roleId ? { roleId: step.roleId } : {}),
      objective: step.objective,
      ...(acceptance
        ? { acceptanceCriteria: acceptance, dictatorAcceptanceCriteria: acceptance }
        : {})
    }
  })

  return {
    schemaVersion: 2,
    revision: v1.revision,
    updatedAt: v1.updatedAt,
    slots: normalizedSlots,
    ...(workflow.length > 0 ? { workflow } : {})
  }
}
