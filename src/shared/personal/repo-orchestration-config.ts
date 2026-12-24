import { z } from 'zod'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import {
  AgentSlotSchema,
  DEFAULT_AGENT_SLOTS,
  cloneAgentSlot,
  getLeaderSlot,
  getWorkerSlots,
  normalizeAgentSlots,
  toOrcaAgentId,
  type AgentSlotInput,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from './agent-slots'
import { formatOrchestrationRosterForLeader } from './leader-roster-brief'
export { formatOrchestrationRosterForLeader }
import {
  REPO_ORCHESTRATION_LEGACY_SCHEMA_VERSION,
  RepoOrchestrationConfigV1Schema,
  RepoWorkflowStepSchema,
  WorkerRoleBindingSchema,
  WorkflowBatonStepSchema,
  upgradeLegacyV1RepoConfig,
  type RepoOrchestrationConfigV1,
  type RepoWorkflowStep,
  type WorkerRoleBinding,
  type WorkflowBatonStep
} from './repo-orchestration-legacy-v1'

export {
  REPO_ORCHESTRATION_LEGACY_SCHEMA_VERSION,
  RepoOrchestrationConfigV1Schema,
  RepoWorkflowStepSchema,
  WorkerRoleBindingSchema,
  WorkflowBatonStepSchema,
  upgradeLegacyV1RepoConfig,
  type RepoOrchestrationConfigV1,
  type RepoWorkflowStep,
  type WorkerRoleBinding,
  type WorkflowBatonStep
}

export const REPO_ORCHESTRATION_DIR = '.orca'
export const REPO_ORCHESTRATION_FILENAME = 'orchestration.json'
export const REPO_ORCHESTRATION_SCHEMA_VERSION = 2 as const

export const RepoOrchestrationConfigV2Schema = z
  .object({
    schemaVersion: z.literal(REPO_ORCHESTRATION_SCHEMA_VERSION),
    revision: z.number().int().min(1),
    updatedAt: z.string().min(1),
    slots: z.array(AgentSlotSchema).min(1).max(64),
    workflow: z.array(RepoWorkflowStepSchema).max(64).optional(),
    dictatorSlotId: z.string().trim().min(1).max(64).optional(),
    workerBindings: z.array(WorkerRoleBindingSchema).max(32).optional()
  })
  .superRefine((config, ctx) => {
    const stepIds = new Set<string>()
    for (let i = 0; i < (config.workflow ?? []).length; i++) {
      const step = config.workflow![i]
      if (stepIds.has(step.stepId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['workflow', i, 'stepId'],
          message: `Duplicate workflow stepId "${step.stepId}".`
        })
      }
      stepIds.add(step.stepId)
    }
  })

export const RepoOrchestrationConfigSchema = z.union([
  RepoOrchestrationConfigV2Schema,
  RepoOrchestrationConfigV1Schema
])

export type RepoOrchestrationConfig = {
  schemaVersion: typeof REPO_ORCHESTRATION_SCHEMA_VERSION
  revision: number
  updatedAt: string
  slots: NormalizedAgentSlot[]
  workflow?: RepoWorkflowStep[]
  /** @deprecated Legacy v1 compatibility field; v2 persists `slots` directly. */
  dictatorSlotId?: string
  /** @deprecated Legacy v1 compatibility field; v2 persists `slots` directly. */
  workerBindings?: WorkerRoleBinding[]
}

export type EffectiveOrchestrationRoster = {
  source: 'project' | 'global'
  slots: NormalizedAgentSlot[]
  leader: NormalizedAgentSlot
  workers: NormalizedAgentSlot[]
  revision: number
  workflow: RepoWorkflowStep[]
}

export type ProjectDefaultLeaderLaunch = {
  source: 'project' | 'global'
  slotId: string
  name: string
  harness: PersonalHarnessId
  agent: Extract<TuiAgent, 'antigravity' | 'claude' | 'codex'>
  model?: string
  effort?: string
  profileName?: string
  extraArgs?: string[]
}

export function parseRepoOrchestrationConfig(
  raw: unknown,
  globalSlotsInput: readonly AgentSlotInput[] = DEFAULT_AGENT_SLOTS
): RepoOrchestrationConfig {
  const parsed = RepoOrchestrationConfigSchema.parse(raw)
  if (parsed.schemaVersion === REPO_ORCHESTRATION_LEGACY_SCHEMA_VERSION) {
    return upgradeLegacyV1RepoConfig(parsed, globalSlotsInput)
  }
  const normalizedSlots = normalizeAgentSlots(parsed.slots)
  const workflow = parsed.workflow?.map((step) => {
    const acceptance = step.acceptanceCriteria ?? step.dictatorAcceptanceCriteria
    return {
      stepId: step.stepId,
      title: step.title,
      ...(step.slotId ? { slotId: step.slotId } : {}),
      ...(step.roleId ? { roleId: step.roleId } : {}),
      objective: step.objective,
      ...(acceptance ? { acceptanceCriteria: acceptance } : {})
    }
  })
  return {
    schemaVersion: REPO_ORCHESTRATION_SCHEMA_VERSION,
    revision: parsed.revision,
    updatedAt: parsed.updatedAt,
    slots: normalizedSlots,
    ...(workflow && workflow.length > 0 ? { workflow } : {})
  }
}

export function createDefaultRepoOrchestrationConfig(
  globalSlotsInput: readonly AgentSlotInput[] = DEFAULT_AGENT_SLOTS,
  nowIso: string = new Date().toISOString()
): RepoOrchestrationConfig {
  const slots = normalizeAgentSlots(globalSlotsInput).map(cloneAgentSlot)
  return parseRepoOrchestrationConfig({
    schemaVersion: REPO_ORCHESTRATION_SCHEMA_VERSION,
    revision: 1,
    updatedAt: nowIso,
    slots
  })
}

export const createStarterRepoOrchestrationConfig = createDefaultRepoOrchestrationConfig

export function resolveEffectiveOrchestrationRoster(
  projectConfig: RepoOrchestrationConfig | null,
  globalSlotsInput: readonly AgentSlotInput[] = DEFAULT_AGENT_SLOTS
): EffectiveOrchestrationRoster {
  const slots = normalizeAgentSlots(projectConfig ? projectConfig.slots : globalSlotsInput)
  const leader = getLeaderSlot(slots) ?? DEFAULT_AGENT_SLOTS[0]
  const workers = getWorkerSlots(slots)
  return projectConfig
    ? {
        source: 'project',
        slots,
        leader,
        workers,
        revision: projectConfig.revision,
        workflow: projectConfig.workflow ?? []
      }
    : { source: 'global', slots, leader, workers, revision: 0, workflow: [] }
}

export function resolveProjectDefaultLeaderLaunch(
  roster: EffectiveOrchestrationRoster
): ProjectDefaultLeaderLaunch {
  const { leader } = roster
  const model = leader.launchConfig?.model?.trim() || undefined
  const rawEffort = leader.launchConfig?.effort?.trim() || undefined
  const effort = rawEffort && rawEffort.toLowerCase() !== 'default' ? rawEffort : undefined
  const profileName = leader.launchConfig?.profileName?.trim() || undefined
  const extraArgs = leader.launchConfig?.extraArgs?.length
    ? [...leader.launchConfig.extraArgs]
    : undefined
  return {
    source: roster.source,
    slotId: leader.id,
    name: leader.name,
    harness: leader.harness,
    agent: toOrcaAgentId(leader.harness),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(profileName ? { profileName } : {}),
    ...(extraArgs ? { extraArgs } : {})
  }
}

export function validateRepoConfigAgainstSlots(
  config: RepoOrchestrationConfig,
  _globalSlotsInput?: readonly AgentSlotInput[]
): string[] {
  const slotIds = new Set(config.slots.map((slot) => slot.id))
  const issues: string[] = []
  for (const step of config.workflow ?? []) {
    if (step.slotId && !slotIds.has(step.slotId)) {
      issues.push(
        `Workflow step "${step.stepId}" references missing project Agent Slot "${step.slotId}".`
      )
    }
  }
  return issues
}

export type RepoOrchestrationConfigDraft =
  | { slots: readonly AgentSlotInput[]; workflow?: readonly RepoWorkflowStep[] }
  | {
      slots?: readonly AgentSlotInput[]
      dictatorSlotId?: string
      workerBindings?: readonly WorkerRoleBinding[]
      workflow?: readonly RepoWorkflowStep[]
    }

export function bumpRepoOrchestrationRevision(
  previous: RepoOrchestrationConfig | null,
  nextDraft: RepoOrchestrationConfigDraft,
  nowIso: string = new Date().toISOString(),
  minBaseRevision = 0,
  globalSlotsInput: readonly AgentSlotInput[] = DEFAULT_AGENT_SLOTS
): RepoOrchestrationConfig {
  const nextRevision = Math.max(previous?.revision ?? 0, minBaseRevision) + 1
  if ('slots' in nextDraft && Array.isArray(nextDraft.slots) && nextDraft.slots.length > 0) {
    return parseRepoOrchestrationConfig(
      {
        schemaVersion: REPO_ORCHESTRATION_SCHEMA_VERSION,
        revision: nextRevision,
        updatedAt: nowIso,
        slots: nextDraft.slots,
        ...(nextDraft.workflow && nextDraft.workflow.length > 0
          ? { workflow: nextDraft.workflow }
          : {})
      },
      globalSlotsInput
    )
  }
  if (
    'dictatorSlotId' in nextDraft &&
    nextDraft.dictatorSlotId &&
    'workerBindings' in nextDraft &&
    Array.isArray(nextDraft.workerBindings) &&
    nextDraft.workerBindings.length > 0
  ) {
    const workflow =
      nextDraft.workflow && nextDraft.workflow.length > 0
        ? nextDraft.workflow
        : [
            {
              stepId: 'default-step',
              title: '执行任务',
              roleId: nextDraft.workerBindings[0].roleId,
              objective: nextDraft.workerBindings[0].responsibility,
              dictatorAcceptanceCriteria: 'Leader 验收通过'
            }
          ]
    return parseRepoOrchestrationConfig(
      {
        schemaVersion: REPO_ORCHESTRATION_LEGACY_SCHEMA_VERSION,
        revision: nextRevision,
        updatedAt: nowIso,
        dictatorSlotId: nextDraft.dictatorSlotId,
        workerBindings: nextDraft.workerBindings,
        workflow
      },
      globalSlotsInput
    )
  }
  const preservedSlots = previous?.slots ?? normalizeAgentSlots(globalSlotsInput)
  const preservedWorkflow = nextDraft.workflow ?? previous?.workflow
  return parseRepoOrchestrationConfig(
    {
      schemaVersion: REPO_ORCHESTRATION_SCHEMA_VERSION,
      revision: nextRevision,
      updatedAt: nowIso,
      slots: preservedSlots,
      ...(preservedWorkflow && preservedWorkflow.length > 0 ? { workflow: preservedWorkflow } : {})
    },
    globalSlotsInput
  )
}
