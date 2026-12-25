import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { z } from 'zod'
import { AgentSlotSchema } from '../../personal/agent-slots'
import {
  RepoWorkflowStepSchema,
  WorkerRoleBindingSchema
} from '../../personal/repo-orchestration-config'
export const PersonalProject = lazyZodSchema(() => z.object({ repoPath: z.string().trim().min(1) }))
const slots = lazyZodSchema(() => z.array(AgentSlotSchema).min(1).max(64))
const workflow = lazyZodSchema(() => z.array(RepoWorkflowStepSchema).max(64).optional())
const draft = lazyZodSchema(() =>
  z.strictObject({
    slots: slots.optional(),
    workflow,
    dictatorSlotId: z.string().min(1).max(64).optional(),
    workerBindings: z.array(WorkerRoleBindingSchema).max(32).optional()
  })
)
export const PersonalRoster = lazyZodSchema(() =>
  PersonalProject.extend({
    repoPath: PersonalProject.shape.repoPath.nullish()
  })
)
export const PersonalMode = lazyZodSchema(() =>
  PersonalProject.extend({ mode: z.enum(['dev', 'create']) })
)
export const PersonalConfig = lazyZodSchema(() => PersonalProject.extend({ draft }))
export const PersonalSlots = lazyZodSchema(() => PersonalProject.extend({ slots, workflow }))
export const PersonalRun = lazyZodSchema(() => PersonalProject.extend({ runId: z.string().min(1) }))
export const PersonalDispatch = lazyZodSchema(() =>
  PersonalProject.extend({
    dispatchId: z.string().min(1),
    stepIndex: z.number().int().nonnegative().optional()
  })
)

export const DesktopHelpers = lazyZodSchema(() =>
  z.strictObject({ action: z.enum(['status', 'install', 'cancel', 'remove']) })
)
export const IdleAgentPane = lazyZodSchema(() =>
  z.strictObject({
    worktreeId: z.string().min(1),
    paneKey: z.string().min(1),
    ptyId: z.string().min(1),
    receivedAt: z.number().int().positive(),
    sessionId: z.string().min(1)
  })
)
export const AgentStatusPane = lazyZodSchema(() => z.object({ paneKey: z.string().min(1) }))
