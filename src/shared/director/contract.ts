import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { launchesSchema, MAX_MESSAGE, teamSchema, type SlotLaunch, type Team } from './team'

export const directorCommandSchema = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('read') }),
    z.strictObject({
      action: z.literal('save'),
      revision: z.string(),
      team: teamSchema,
      launches: launchesSchema
    }),
    z.strictObject({
      action: z.literal('send'),
      mode: z.enum(['create', 'dev']),
      text: z.string().trim().min(1).max(MAX_MESSAGE),
      revision: z.string()
    }),
    z.strictObject({
      action: z.literal('resume'),
      runId: z.string(),
      text: z.string().trim().max(MAX_MESSAGE)
    }),
    z.strictObject({ action: z.literal('stop'), runId: z.string() })
  ])
)

export type DirectorCommand = z.infer<typeof directorCommandSchema>
export type DirectorMode = 'create' | 'dev'
export type Phase = 'planning' | 'working' | 'reviewing' | 'blocked' | 'done' | 'stopped'

export type DirectorEvent = {
  id: string
  at: number
  runId: string
  kind:
    | 'human'
    | 'director'
    | 'dispatch'
    | 'report'
    | 'accept'
    | 'revise'
    | 'plan'
    | 'error'
    | 'finish'
  actor: string
  text: string
  target?: string
  stepId?: string
}

export type DirectorRunView = {
  id: string
  mode: DirectorMode
  goal: string
  phase: Phase
  accepted: string[]
  director: string
  worker?: string
  workerId?: string
  stepId?: string
  error?: string
  pendingChanges: boolean
}

export type TeamSettings = {
  team: Team
  launches: SlotLaunch[]
  revision: string
  saved: boolean
}

export type DirectorView = TeamSettings & {
  worktree: string
  run?: DirectorRunView
  events: DirectorEvent[]
  editing: boolean
  configError?: string
  sequence: number
}

export type DirectorApi = {
  request: (worktreeId: string, command: DirectorCommand) => Promise<DirectorView>
  onChange: (listener: (worktreeId: string, view: DirectorView) => void) => () => void
}

export function isActive(phase: Phase | undefined): boolean {
  return phase === 'planning' || phase === 'working' || phase === 'reviewing'
}
