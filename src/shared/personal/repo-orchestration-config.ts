import { z } from 'zod'
import {
  DEFAULT_AGENT_SLOTS,
  getDictatorSlot,
  getWorkerSlots,
  normalizeAgentSlots,
  type AgentSlot
} from './agent-slots'

export const REPO_ORCHESTRATION_DIR = '.orca'
export const REPO_ORCHESTRATION_FILENAME = 'orchestration.json'
export const REPO_ORCHESTRATION_SCHEMA_VERSION = 1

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

export const WorkflowBatonStepSchema = z.object({
  stepId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  title: z.string().trim().min(1).max(120),
  roleId: z.string().trim().min(1).max(64),
  objective: z.string().trim().min(1).max(2000),
  dictatorAcceptanceCriteria: z.string().trim().min(1).max(1000)
})

export type WorkflowBatonStep = z.infer<typeof WorkflowBatonStepSchema>

export const RepoOrchestrationConfigSchema = z
  .object({
    schemaVersion: z.literal(REPO_ORCHESTRATION_SCHEMA_VERSION),
    revision: z.number().int().min(1),
    updatedAt: z.string().min(1),
    dictatorSlotId: z.string().trim().min(1).max(64),
    workerBindings: z.array(WorkerRoleBindingSchema).min(1).max(32),
    workflow: z.array(WorkflowBatonStepSchema).min(1).max(64)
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
      if (binding.slotId === config.dictatorSlotId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['workerBindings', i, 'slotId'],
          message: `Layer 2 role "${binding.roleId}" cannot bind to the Layer 1 Dictator slot "${config.dictatorSlotId}".`
        })
      }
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
      if (!roleIds.has(step.roleId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['workflow', i, 'roleId'],
          message: `Workflow step "${step.stepId}" references unknown Layer 2 roleId "${step.roleId}".`
        })
      }
    }
  })

export type RepoOrchestrationConfig = z.infer<typeof RepoOrchestrationConfigSchema>

export function parseRepoOrchestrationConfig(raw: unknown): RepoOrchestrationConfig {
  return RepoOrchestrationConfigSchema.parse(raw)
}

export function createStarterRepoOrchestrationConfig(
  slotsInput: readonly AgentSlot[] = DEFAULT_AGENT_SLOTS,
  nowIso: string = new Date().toISOString()
): RepoOrchestrationConfig {
  const slots = normalizeAgentSlots(slotsInput)
  const dictator = getDictatorSlot(slots) ?? DEFAULT_AGENT_SLOTS[0]
  const workers = getWorkerSlots(slots)
  const primaryWorker = workers[0] ?? DEFAULT_AGENT_SLOTS[1]
  const auditWorker = workers[1] ?? primaryWorker

  const workerBindings: WorkerRoleBinding[] = [
    {
      roleId: 'implementer',
      slotId: primaryWorker.id,
      responsibility:
        primaryWorker.preferenceNote ||
        'Implement vertical slices and run narrow local verification.'
    }
  ]

  if (auditWorker.id !== primaryWorker.id) {
    workerBindings.push({
      roleId: 'auditor',
      slotId: auditWorker.id,
      responsibility:
        auditWorker.preferenceNote ||
        'Perform read-only adversarial audit and regression verification.'
    })
  }

  const workflow: WorkflowBatonStep[] = [
    {
      stepId: 'implement-slice',
      title: '实现垂直切片',
      roleId: 'implementer',
      objective: '按独裁者拆分的目标完成代码实现与最小必要本地验证，不越权派生下级 Worker。',
      dictatorAcceptanceCriteria: '代码改动聚焦当前切片、关键路径实测通过且符合仓库规范。'
    },
    {
      stepId: 'adversarial-audit',
      title: '只读对抗审计',
      roleId: workerBindings.some((b) => b.roleId === 'auditor') ? 'auditor' : 'implementer',
      objective: '以只读方式复核 diff、边界条件、并发/状态机不变量与回归风险，并给出明确结论。',
      dictatorAcceptanceCriteria: '所有 BLOCKER/MAJOR 缺陷已关闭并获得明确 APPROVE。'
    }
  ]

  return parseRepoOrchestrationConfig({
    schemaVersion: REPO_ORCHESTRATION_SCHEMA_VERSION,
    revision: 1,
    updatedAt: nowIso,
    dictatorSlotId: dictator.id,
    workerBindings,
    workflow
  })
}

export function validateRepoConfigAgainstSlots(
  config: RepoOrchestrationConfig,
  slotsInput: readonly AgentSlot[]
): string[] {
  const slots = normalizeAgentSlots(slotsInput)
  const slotById = new Map(slots.map((slot) => [slot.id, slot]))
  const activeDictator = getDictatorSlot(slots)
  const issues: string[] = []

  const configuredDictator = slotById.get(config.dictatorSlotId)
  if (!configuredDictator) {
    issues.push(
      `Repo dictatorSlotId "${config.dictatorSlotId}" does not match any configured Agent Slot.`
    )
  } else if (activeDictator && activeDictator.id !== config.dictatorSlotId) {
    issues.push(
      `Repo dictatorSlotId "${config.dictatorSlotId}" conflicts with active global Layer 1 Dictator "${activeDictator.id}".`
    )
  }

  for (const binding of config.workerBindings) {
    if (!slotById.has(binding.slotId)) {
      issues.push(
        `Layer 2 role "${binding.roleId}" references missing Agent Slot "${binding.slotId}".`
      )
    } else if (activeDictator && binding.slotId === activeDictator.id) {
      issues.push(
        `Layer 2 role "${binding.roleId}" cannot bind to the active global Layer 1 Dictator "${activeDictator.id}".`
      )
    }
  }

  return issues
}

export function bumpRepoOrchestrationRevision(
  previous: RepoOrchestrationConfig | null,
  nextDraft: Omit<RepoOrchestrationConfig, 'schemaVersion' | 'revision' | 'updatedAt'>,
  nowIso: string = new Date().toISOString(),
  minBaseRevision = 0
): RepoOrchestrationConfig {
  const baseRevision = Math.max(previous?.revision ?? 0, minBaseRevision)
  return parseRepoOrchestrationConfig({
    ...nextDraft,
    schemaVersion: REPO_ORCHESTRATION_SCHEMA_VERSION,
    revision: baseRevision + 1,
    updatedAt: nowIso
  })
}
