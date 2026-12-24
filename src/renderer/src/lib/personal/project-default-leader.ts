import { useEffect, useSyncExternalStore } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { AppState } from '@/store/types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import {
  resolveEffectiveOrchestrationRoster,
  resolveProjectDefaultLeaderLaunch,
  type ProjectDefaultLeaderLaunch
} from '../../../../shared/personal/repo-orchestration-config'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import type { WorktreeCreationRequest } from '@/lib/workspace/creation/pending-worktree-creation'

const cachedLeaderByRepoPath = new Map<string, ProjectDefaultLeaderLaunch>()
const listeners = new Set<() => void>()
let cacheVersion = 0
let subscribedToRepoChanges = false

function notifyCacheListeners(): void {
  cacheVersion += 1
  for (const listener of listeners) {
    listener()
  }
}

function ensureRepoChangeSubscription(): void {
  if (subscribedToRepoChanges || typeof window === 'undefined' || !window.api?.personal) {
    return
  }
  subscribedToRepoChanges = true
  window.api.personal.onRepoStateChanged(({ repoPath }) => {
    if (repoPath) {
      cachedLeaderByRepoPath.delete(repoPath)
      notifyCacheListeners()
      void loadProjectDefaultLeaderLaunch(repoPath)
    }
  })
}

function subscribeLeaderCache(listener: () => void): () => void {
  ensureRepoChangeSubscription()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resolveFallbackProjectDefaultLeaderLaunch(
  settings?: Pick<GlobalSettings, 'personalAgentSlots'> | null
): ProjectDefaultLeaderLaunch {
  return resolveProjectDefaultLeaderLaunch(
    resolveEffectiveOrchestrationRoster(null, settings?.personalAgentSlots)
  )
}

export function hasCachedProjectDefaultLeaderLaunch(repoPath: string | null | undefined): boolean {
  const normalizedPath = repoPath?.trim()
  return Boolean(normalizedPath && cachedLeaderByRepoPath.has(normalizedPath))
}

export function readCachedProjectDefaultLeaderLaunch(
  repoPath: string | null | undefined,
  settings?: Pick<GlobalSettings, 'personalAgentSlots'> | null
): ProjectDefaultLeaderLaunch {
  const normalizedPath = repoPath?.trim()
  if (normalizedPath) {
    const cached = cachedLeaderByRepoPath.get(normalizedPath)
    if (cached) {
      return cached
    }
  }
  return resolveFallbackProjectDefaultLeaderLaunch(settings)
}

export async function loadProjectDefaultLeaderLaunch(
  repoPath: string | null | undefined,
  settings?: Pick<GlobalSettings, 'personalAgentSlots'> | null
): Promise<ProjectDefaultLeaderLaunch> {
  const normalizedPath = repoPath?.trim() || null
  const personalApi = typeof window !== 'undefined' ? window.api?.personal : undefined
  if (!personalApi?.getEffectiveRoster) {
    return readCachedProjectDefaultLeaderLaunch(normalizedPath, settings)
  }
  try {
    const roster = await personalApi.getEffectiveRoster({ repoPath: normalizedPath })
    const launch = resolveProjectDefaultLeaderLaunch(roster)
    if (normalizedPath) {
      cachedLeaderByRepoPath.set(normalizedPath, launch)
      notifyCacheListeners()
    }
    return launch
  } catch {
    return readCachedProjectDefaultLeaderLaunch(normalizedPath, settings)
  }
}

export function useProjectDefaultLeaderLaunch(
  repoPath: string | null | undefined
): ProjectDefaultLeaderLaunch {
  const personalAgentSlots = useAppStoreKey('settings', (s) => s?.personalAgentSlots)
  const normalizedPath = repoPath?.trim() || null
  useSyncExternalStore(
    subscribeLeaderCache,
    () => cacheVersion,
    () => 0
  )

  useEffect(() => {
    if (!normalizedPath) {
      return
    }
    void loadProjectDefaultLeaderLaunch(normalizedPath, { personalAgentSlots })
  }, [normalizedPath, personalAgentSlots])

  return readCachedProjectDefaultLeaderLaunch(normalizedPath, { personalAgentSlots })
}

export function resolveRepoPathForWorktree(
  state: Pick<AppState, 'repos' | 'worktreesByRepo' | 'folderWorkspaces'>,
  worktreeId: string
): string | null {
  const scope = parseWorkspaceKey(worktreeId)
  if (scope?.type === 'folder') {
    const folder = state.folderWorkspaces?.find((item) => item.id === scope.folderWorkspaceId)
    return folder?.folderPath ?? null
  }
  const targetWorktreeId = scope?.type === 'worktree' ? scope.worktreeId : worktreeId
  for (const [repoId, worktrees] of Object.entries(state.worktreesByRepo ?? {})) {
    if (worktrees.some((worktree) => worktree.id === targetWorktreeId)) {
      return state.repos?.find((repo) => repo.id === repoId)?.path ?? null
    }
  }
  return null
}

export function resolveRepoPathForProjectSelection(
  state: Pick<AppState, 'repos' | 'projectGroups'>,
  args: { repoId?: string | null; projectGroupId?: string | null }
): string | null {
  if (args.repoId) {
    const repo = state.repos?.find((entry) => entry.id === args.repoId)
    if (repo?.path) {
      return repo.path
    }
  }
  if (args.projectGroupId) {
    const group = state.projectGroups?.find((entry) => entry.id === args.projectGroupId)
    if (group?.parentPath) {
      return group.parentPath
    }
  }
  return null
}

type LaunchInputs = WorktreeCreationRequest['launchInputs']
type LegacyLaunchInputs = WorktreeCreationRequest['legacyLaunchInputs']

function mergeLeaderLaunchSessionView(
  existing: Readonly<Record<string, string>> | undefined,
  leaderLaunch: Pick<ProjectDefaultLeaderLaunch, 'model' | 'effort'>
): Record<string, string> | undefined {
  const explicitModel = existing?.model?.trim() || undefined
  const leaderModel = leaderLaunch.model?.trim() || undefined
  const leaderEffort = leaderLaunch.effort?.trim() || undefined
  if (explicitModel !== undefined && explicitModel !== leaderModel) {
    return existing ? { ...existing } : undefined
  }
  const explicitEffort = existing?.effort?.trim() || undefined
  const merged: Record<string, string> = {
    ...existing,
    ...(!explicitModel && leaderModel ? { model: leaderModel } : {}),
    ...(!explicitEffort && leaderEffort ? { effort: leaderEffort } : {})
  }
  return Object.keys(merged).length > 0 ? merged : existing ? { ...existing } : undefined
}

function mergeSingleLaunchInputs(
  inputs: LaunchInputs,
  leaderLaunch: Pick<ProjectDefaultLeaderLaunch, 'model' | 'effort'>
): NonNullable<LaunchInputs> {
  const sessionBase = inputs?.sessionOptions
  const chatBase = inputs?.chatSessionOptions ?? inputs?.sessionOptions
  const sessionOptions = mergeLeaderLaunchSessionView(sessionBase, leaderLaunch)
  const chatSessionOptions = mergeLeaderLaunchSessionView(chatBase, leaderLaunch)
  return {
    ...inputs,
    ...(sessionOptions ? { sessionOptions } : {}),
    ...(chatSessionOptions ? { chatSessionOptions } : {})
  }
}

export function mergeProjectLeaderLaunchInputs(args: {
  launchInputs?: LaunchInputs
  legacyLaunchInputs?: LegacyLaunchInputs
  quickAgent: TuiAgent | null
  leaderLaunch: ProjectDefaultLeaderLaunch
}): {
  launchInputs?: LaunchInputs
  legacyLaunchInputs?: LegacyLaunchInputs
} {
  const { launchInputs, legacyLaunchInputs, quickAgent, leaderLaunch } = args
  if (
    !quickAgent ||
    quickAgent !== leaderLaunch.agent ||
    (!leaderLaunch.model?.trim() && !leaderLaunch.effort?.trim())
  ) {
    return {
      ...(launchInputs ? { launchInputs } : {}),
      ...(legacyLaunchInputs ? { legacyLaunchInputs } : {})
    }
  }
  if (!launchInputs && !legacyLaunchInputs) {
    return {
      launchInputs: mergeSingleLaunchInputs(undefined, leaderLaunch),
      legacyLaunchInputs: mergeSingleLaunchInputs(undefined, leaderLaunch)
    }
  }
  return {
    ...(launchInputs ? { launchInputs: mergeSingleLaunchInputs(launchInputs, leaderLaunch) } : {}),
    ...(legacyLaunchInputs
      ? { legacyLaunchInputs: mergeSingleLaunchInputs(legacyLaunchInputs, leaderLaunch) }
      : {})
  }
}
