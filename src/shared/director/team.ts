import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const HARNESSES = ['agy', 'claude', 'codex'] as const
export const TEAM_PATH = '.orca/team.json'
export const MAX_MESSAGE = 32_000

export const slotId = lazyZodSchema(() => z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/))
export const stepSchema = lazyZodSchema(() =>
  z.strictObject({
    id: slotId,
    workerId: slotId,
    task: z.string().trim().min(1).max(4000),
    acceptance: z.string().trim().min(1).max(4000)
  })
)

export const slotSchema = lazyZodSchema(() =>
  z.strictObject({
    id: slotId,
    name: z.string().trim().min(1).max(80),
    harness: z.enum(HARNESSES),
    modelLabel: z.string().trim().max(160),
    preference: z.string().trim().max(4000)
  })
)

export const teamSchema = lazyZodSchema(() =>
  z
    .strictObject({
      version: z.literal(1),
      directorId: slotId,
      slots: z.array(slotSchema).min(1).max(64),
      brief: z.string().trim().max(16_000),
      steps: z.array(stepSchema).max(128)
    })
    .superRefine((team, ctx) => {
      const ids = new Set(team.slots.map((slot) => slot.id))
      if (ids.size !== team.slots.length || !ids.has(team.directorId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Choose exactly one director and use unique slot IDs.'
        })
      }
      if (new Set(team.steps.map((step) => step.id)).size !== team.steps.length) {
        ctx.addIssue({ code: 'custom', message: 'Each step needs a unique ID.' })
      }
      for (const step of team.steps) {
        if (!ids.has(step.workerId) || step.workerId === team.directorId) {
          ctx.addIssue({ code: 'custom', message: `Step ${step.id} must target a worker slot.` })
        }
      }
    })
)

// Executable choices belong to this computer. They are never read from the checkout.
export const launchSchema = lazyZodSchema(() =>
  z.strictObject({
    slotId,
    harness: z.enum(HARNESSES),
    executable: z
      .string()
      .trim()
      .max(4096)
      .regex(/^[^\0\r\n]*$/),
    args: z
      .array(
        z
          .string()
          .max(4096)
          .regex(/^[^\0\r\n]+$/)
      )
      .max(80)
  })
)
export const launchesSchema = lazyZodSchema(() => z.array(launchSchema).max(64))

export type Team = z.infer<typeof teamSchema>
export type Slot = z.infer<typeof slotSchema>
export type Harness = Slot['harness']
export type Step = z.infer<typeof stepSchema>
export type SlotLaunch = z.infer<typeof launchSchema>

export function initialTeam(chinese: boolean): Team {
  return {
    version: 1,
    directorId: 'lead',
    slots: [
      {
        id: 'lead',
        name: 'agy',
        harness: 'agy',
        modelLabel: '',
        preference: chinese
          ? '陪我发散讨论，分解目标，逐项验收交付。'
          : 'Explore ideas with me, plan work and review every delivery.'
      },
      {
        id: 'build',
        name: 'Claude Code',
        harness: 'claude',
        modelLabel: '',
        preference: chinese
          ? '负责实现和验证，说明改动和未解决的问题。'
          : 'Implement and verify changes. Report any remaining issues.'
      },
      {
        id: 'audit',
        name: 'Codex',
        harness: 'codex',
        modelLabel: '',
        preference: chinese
          ? '独立审查改动，关注回归风险和边界条件。'
          : 'Audit the changes independently for regressions and edge cases.'
      }
    ],
    brief: '',
    steps: [
      {
        id: 'implement',
        workerId: 'build',
        task: chinese ? '根据目标实现改动并验证。' : 'Implement the goal and verify the changes.',
        acceptance: chinese
          ? '检查相关改动和验证结果。'
          : 'Inspect the changes and verification results.'
      },
      {
        id: 'review',
        workerId: 'audit',
        task: chinese
          ? '独立审查实现并报告发现。'
          : 'Review the implementation and report findings.',
        acceptance: chinese
          ? '核实审查结论并处理遗留风险。'
          : 'Check findings and address outstanding risks.'
      }
    ]
  }
}

export function launchFor(slot: Slot, launches: SlotLaunch[]): SlotLaunch {
  return (
    launches.find((entry) => entry.slotId === slot.id && entry.harness === slot.harness) ?? {
      slotId: slot.id,
      harness: slot.harness,
      executable: '',
      args: []
    }
  )
}

export function directorOf(team: Team): Slot {
  const slot = team.slots.find((entry) => entry.id === team.directorId)
  if (!slot) {
    throw new Error('Missing director slot.')
  }
  return slot
}

export function nextStep(team: Team, accepted: readonly string[]): Step | undefined {
  return team.steps.find((step) => !accepted.includes(step.id))
}
