import { z } from 'zod'
import {
  BUNDLED_SKILL_OP_KINDS,
  BUNDLED_SKILL_OP_STATUSES,
  LocalBundledSkillExecuteRequestSchema
} from '../../../src/shared/skills/bundled/bundled-skill-plan'
import {
  SkillDeletePlanSchema,
  SkillDeleteResultSchema,
  SkillDeleteRequestSchema,
  type SkillDeleteBlockReason,
  type SkillDeleteRequest
} from '../../../src/shared/skills/deletion/skill-delete-contract'
import type { SkillDiscoveryTarget } from '../../../src/shared/skills/discovery/skills'
import type { Desktop } from '../shell/desktop'
import { tr } from '../i18n/language'

export const inventory = z.object({
  skills: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      description: z.string().nullable(),
      installed: z.boolean(),
      providers: z.array(z.string()),
      sourceKind: z.string(),
      sourceLabel: z.string(),
      rootPath: z.string(),
      rootPaths: z.array(z.string()).optional(),
      directoryPath: z.string(),
      skillFilePath: z.string(),
      updatedAt: z.number().nullable(),
      pluginName: z.string().optional()
    })
  ),
  sources: z.array(
    z.object({ path: z.string(), exists: z.boolean(), skippedReason: z.string().optional() })
  )
})
export type Skill = z.infer<typeof inventory>['skills'][number]
const blocked: Record<SkillDeleteBlockReason, string> = {
  bundled: 'Bundled with Sunshine — it would be restored',
  plugin: 'Installed by a plugin — remove the plugin instead',
  unowned: 'This skill lives outside Sunshine’s skill folders — delete it where it is stored',
  missing: 'This skill is no longer on disk',
  stale: 'This skill changed since the list was loaded — refresh and try again'
}

async function preview(app: Desktop, req: SkillDeleteRequest) {
  const plan = SkillDeletePlanSchema.parse(
    await app.client.call('skills.previewDelete', req, 30000)
  )
  const [entry] = plan.skills
  if (
    plan.operationId !== req.operationId ||
    plan.skills.length !== 1 ||
    entry.id !== req.skills[0].id
  ) {
    throw new Error(tr(blocked.stale))
  }
  if (entry.blocked) {
    throw new Error(tr(blocked[entry.blocked]))
  }
  if (!entry.placements.length) {
    throw new Error(tr('That skill cannot be deleted from here.'))
  }
  return entry
}

export async function removal(app: Desktop, target: SkillDiscoveryTarget, skill: Skill) {
  const { id, directoryPath, skillFilePath, name, updatedAt } = skill
  const request = SkillDeleteRequestSchema.parse({
    operationId: crypto.randomUUID(),
    target,
    skills: [{ id, directoryPath, skillFilePath, name, updatedAt }]
  })
  return { request, entry: await preview(app, request) }
}
export type Removal = Awaited<ReturnType<typeof removal>>

export async function remove(app: Desktop, { request, entry }: Removal, current: () => boolean) {
  if (
    !current() ||
    JSON.stringify(await preview(app, request)) !== JSON.stringify(entry) ||
    !current()
  ) {
    throw new Error(tr(blocked.stale))
  }
  const result = SkillDeleteResultSchema.parse(
    await app.client.call('skills.delete', request, 60000)
  )
  const [row] = result.skills
  if (
    result.operationId !== request.operationId ||
    result.skills.length !== 1 ||
    row.id !== entry.id
  ) {
    throw new Error(tr('Could not delete skills'))
  }
  if (row.status === 'deleted') {
    return
  }
  const messages = {
    busy: 'Busy — another skill operation is in progress',
    skipped: 'Skipped',
    partial: 'Partly removed — some files are still on disk under a hidden name',
    failed: 'Failed — nothing changed'
  }
  throw new Error(
    [
      tr(row.blocked ? blocked[row.blocked] : messages[row.status]),
      ...(row.stagedPaths ?? [])
    ].join('\n')
  )
}

export const names = ['sunshine-cli', 'sunshine-orchestration'] as const
export type Name = (typeof names)[number]
const operation = z.object({
  kind: z.enum(BUNDLED_SKILL_OP_KINDS),
  path: z.string().min(1),
  agents: z.array(z.string()),
  reason: z.string().optional(),
  cleanup: z.array(z.object({ action: z.enum(['backup', 'delete']), path: z.string() })),
  previous: z
    .array(
      z.object({
        path: z.string(),
        forward: z.boolean().optional(),
        retain: z.boolean().optional()
      })
    )
    .optional(),
  linkTarget: z.string().optional(),
  restoreFrom: z.object({ path: z.string() }).optional()
})
const plans = z.object({
  scope: z.literal('global'),
  planDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  skills: z.array(z.object({ name: z.string(), ops: z.array(operation) })).length(1)
})
const outcome = z.object({
  scope: z.literal('global'),
  skills: z
    .array(
      z.object({
        name: z.string(),
        status: z.enum(['ran', 'changed', 'busy']),
        ops: z.array(
          z.object({
            path: z.string(),
            kind: z.enum(BUNDLED_SKILL_OP_KINDS),
            status: z.enum(BUNDLED_SKILL_OP_STATUSES),
            error: z.string().optional(),
            reason: z.string().optional(),
            backupPath: z.string().optional(),
            backupPaths: z.array(z.string()).optional(),
            strandedPath: z.string().optional()
          })
        )
      })
    )
    .length(1)
})

export async function planSkill(app: Desktop, name: Name, signal: AbortSignal) {
  const request = { names: [name] }
  const plan = plans.parse(await app.client.call('skills.planBundledOrca', request, 30000, signal))
  const [row] = plan.skills
  if (row.name !== name || row.ops.some((op) => op.kind === 'replace')) {
    throw new Error(tr('Needs attention'))
  }
  const ops = row.ops
  const changes = ops.filter(
    (op) =>
      !['keep', 'leave'].includes(op.kind) ||
      op.cleanup.length ||
      op.previous?.some((ref) => !ref.retain)
  )
  const agents = [...new Set(ops.flatMap((o) => o.agents))]
  const current = !!ops.length && !changes.length && ops.every((o) => o.kind === 'keep')
  const action = changes.some(
    (op) => op.kind === 'update' || op.kind === 'restore' || op.cleanup.length
  )
    ? 'Update'
    : 'Install'
  return {
    name,
    ops,
    current,
    agents,
    action,
    available: changes.length > 0,
    request: LocalBundledSkillExecuteRequestSchema.parse({ request, planDigest: plan.planDigest })
  }
}
export type InstallPlan = Awaited<ReturnType<typeof planSkill>>

export async function install(app: Desktop, plan: InstallPlan) {
  const result = outcome.parse(
    await app.client.call('skills.executeBundledOrca', plan.request, 60000)
  )
  const [skill] = result.skills
  if (skill.status !== 'ran' || skill.name !== plan.name || !skill.ops.length) {
    throw new Error(
      tr(
        skill.status === 'busy'
          ? 'Another install is still running'
          : 'Settings changed. Cancel and try again.'
      )
    )
  }
  const problems: string[] = []
  const backups: string[] = []
  for (const op of skill.ops) {
    if (op.status !== 'done' || op.kind === 'leave') {
      problems.push(
        [op.error || op.reason || op.status, op.path, op.strandedPath].filter(Boolean).join(' · ')
      )
    }
    backups.push(...(op.backupPaths ?? (op.backupPath ? [op.backupPath] : [])))
  }
  if (problems.length) {
    throw new Error([tr('Needs attention'), ...problems, ...backups].join('\n'))
  }
  return backups
}
