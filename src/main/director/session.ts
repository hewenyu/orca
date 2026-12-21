import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { launchSchema, slotSchema, stepSchema } from '../../shared/director/team'
import type { DirectorEvent } from '../../shared/director/contract'

const sessionEvent = lazyZodSchema(() =>
  z.strictObject({
    id: z.string(),
    at: z.number(),
    runId: z.string(),
    kind: z.enum([
      'human',
      'director',
      'dispatch',
      'report',
      'accept',
      'revise',
      'plan',
      'error',
      'finish'
    ]),
    actor: z.string(),
    text: z.string(),
    target: z.string().optional(),
    stepId: z.string().optional()
  })
)

// Keep the original pair all the way through review, even if both slots are removed.
const assignmentSchema = lazyZodSchema(() =>
  z.strictObject({
    revision: z.string(),
    step: stepSchema,
    instruction: z.string(),
    brief: z.string(),
    worker: slotSchema,
    director: slotSchema,
    reviewerLaunch: launchSchema,
    workerLaunch: launchSchema,
    report: z.string().optional(),
    failure: z.string().optional()
  })
)

const runSchema = lazyZodSchema(() =>
  z.strictObject({
    id: z.string(),
    goal: z.string(),
    mode: z.enum(['create', 'dev']),
    phase: z.enum(['planning', 'working', 'reviewing', 'blocked', 'done', 'stopped']),
    director: z.string(),
    accepted: z.array(z.string()),
    pending: assignmentSchema.optional(),
    error: z.string().optional(),
    followUp: z.string().optional()
  })
)

export const sessionSchema = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    events: z.array(sessionEvent),
    run: runSchema.optional()
  })
)

export type Assignment = z.infer<typeof assignmentSchema>
export type DirectorRun = z.infer<typeof runSchema>
export type Session = { version: 1; events: DirectorEvent[]; run?: DirectorRun }

export function failureMessage(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues
      .slice(0, 3)
      .map((issue) => [issue.path.join('.'), issue.message].filter(Boolean).join(' · '))
      .join('\n')
  }
  return error instanceof Error ? error.message : String(error)
}
