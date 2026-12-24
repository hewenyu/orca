import { toOrcaAgentId, type AgentSlotInput } from '../../shared/personal/agent-slots'
import type { EffectiveOrchestrationRoster } from '../../shared/personal/repo-orchestration-config'
import { parseWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { readPersonalAgentSlotsFromSettings } from './leader-session-instructions'
import { personalOrchestrationService } from './personal-orchestration-service'

export function resolveWorkerStartSlotOverrides(
  roster: EffectiveOrchestrationRoster,
  input: { slotId?: string; agent?: string; model?: string; effort?: string }
): { agent?: string; model?: string; effort?: string } {
  const slotId = input.slotId?.trim()
  if (!slotId) {
    return {
      ...(input.agent ? { agent: input.agent } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.effort ? { effort: input.effort } : {})
    }
  }
  const slot = roster.slots.find((entry) => entry.id === slotId)
  if (!slot) {
    throw new OrchestrationError(
      'invalid_argument',
      `Unknown Sunshine Agent Slot "${slotId}" for this repository.`
    )
  }
  const slotAgent = toOrcaAgentId(slot.harness)
  const agent = input.agent ?? slotAgent
  const slotModel = slot.launchConfig?.model?.trim() || undefined
  const model = input.model ?? (agent === slotAgent ? slotModel : undefined)
  const rawSlotEffort = slot.launchConfig?.effort?.trim() || undefined
  const slotEffort =
    rawSlotEffort && rawSlotEffort.toLowerCase() !== 'default' ? rawSlotEffort : undefined
  const canInheritEffort = agent === slotAgent && (!input.model || input.model === slotModel)
  const effort = input.effort ?? (canInheritEffort ? slotEffort : undefined)
  return {
    agent,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {})
  }
}

export async function resolveWorkerTargetRepoPath(
  runtime: Pick<OrcaRuntimeService, 'listRepos' | 'showRepo'> &
    Partial<Pick<OrcaRuntimeService, 'requireStore'>>,
  worktree?: { id: string; repoId: string },
  repoSelector?: string
): Promise<string | undefined> {
  let repoPath = worktree?.repoId
    ? runtime.listRepos().find((repo) => repo.id === worktree.repoId)?.path
    : undefined
  if (!repoPath && worktree?.id) {
    try {
      const parsed = parseWorkspaceKey(worktree.id)
      const folderId = parsed?.type === 'folder' ? parsed.folderWorkspaceId : worktree.id
      repoPath = runtime
        .requireStore?.()
        .getFolderWorkspaces?.()
        .find((entry) => entry.id === folderId)?.folderPath
    } catch {}
  }
  if (!repoPath && repoSelector) {
    const directId = repoSelector.startsWith('id:')
      ? repoSelector.slice('id:'.length)
      : repoSelector
    repoPath =
      runtime.listRepos().find((repo) => repo.id === directId)?.path ??
      (await runtime.showRepo(repoSelector).catch(() => undefined))?.path
  }
  return repoPath
}

export async function resolveLocalWorkerSlotStart<
  TParams extends { slotId?: string; agent?: string; model?: string; effort?: string },
  TCreationTarget extends { repoSelector?: string }
>(args: {
  params: TParams
  createsWorktree: boolean
  runtime: Pick<OrcaRuntimeService, 'listRepos' | 'showRepo'> &
    Partial<Pick<OrcaRuntimeService, 'requireStore'>>
  resolveCreationTarget: () => Promise<TCreationTarget>
  resolveExistingWorktree: () => Promise<{ id: string; repoId: string } | undefined>
}): Promise<{
  params: TParams
  creationTarget?: TCreationTarget
  worktree?: { id: string; repoId: string }
}> {
  if (!args.params.slotId?.trim()) {
    return { params: args.params }
  }
  const creationTarget = args.createsWorktree ? await args.resolveCreationTarget() : undefined
  const worktree = args.createsWorktree ? undefined : await args.resolveExistingWorktree()
  const slotRepoPath = await resolveWorkerTargetRepoPath(
    args.runtime,
    worktree,
    creationTarget?.repoSelector
  )
  let globalSlots: readonly AgentSlotInput[] | undefined
  try {
    globalSlots = readPersonalAgentSlotsFromSettings(args.runtime.requireStore?.().getSettings())
  } catch {
    globalSlots = undefined
  }
  const roster = personalOrchestrationService.getEffectiveRoster(slotRepoPath, globalSlots)
  const overrides = resolveWorkerStartSlotOverrides(roster, args.params)
  return {
    params: {
      ...args.params,
      ...(overrides.agent ? { agent: overrides.agent } : {}),
      ...(overrides.model ? { model: overrides.model } : {}),
      ...(overrides.effort ? { effort: overrides.effort } : {})
    },
    creationTarget,
    worktree
  }
}
