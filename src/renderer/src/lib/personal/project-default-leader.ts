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

function withLeaderLaunchSessionOptions(
  existing: Readonly<Record<string, string>> | undefined,
  defaults: { model?: string; effort?: string }
): Record<string, string> {
  return {
    ...existing,
    ...(existing?.model === undefined && defaults.model ? { model: defaults.model } : {}),
    ...(existing?.effort === undefined && defaults.effort ? { effort: defaults.effort } : {})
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
    (!leaderLaunch.model && !leaderLaunch.effort)
  ) {
    return {
      ...(launchInputs ? { launchInputs } : {}),
      ...(legacyLaunchInputs ? { legacyLaunchInputs } : {})
    }
  }
  const explicitModel =
    launchInputs?.sessionOptions?.model ??
    launchInputs?.chatSessionOptions?.model ??
    legacyLaunchInputs?.sessionOptions?.model ??
    legacyLaunchInputs?.chatSessionOptions?.model
  const hasExplicitModel = explicitModel !== undefined
  if (hasExplicitModel && explicitModel !== leaderLaunch.model) {
    return {
      ...(launchInputs ? { launchInputs } : {}),
      ...(legacyLaunchInputs ? { legacyLaunchInputs } : {})
    }
  }
  const hasExplicitEffort =
    launchInputs?.sessionOptions?.effort !== undefined ||
    launchInputs?.chatSessionOptions?.effort !== undefined ||
    legacyLaunchInputs?.sessionOptions?.effort !== undefined ||
    legacyLaunchInputs?.chatSessionOptions?.effort !== undefined
  const defaults = {
    ...(!hasExplicitModel && leaderLaunch.model ? { model: leaderLaunch.model } : {}),
    ...(!hasExplicitEffort && leaderLaunch.effort ? { effort: leaderLaunch.effort } : {})
  }
  if (!defaults.model && !defaults.effort) {
    return {
      ...(launchInputs ? { launchInputs } : {}),
      ...(legacyLaunchInputs ? { legacyLaunchInputs } : {})
    }
  }
  const nextLaunchInputs: LaunchInputs = launchInputs
    ? {
        ...launchInputs,
        sessionOptions: withLeaderLaunchSessionOptions(launchInputs.sessionOptions, defaults),
        chatSessionOptions: withLeaderLaunchSessionOptions(
          launchInputs.chatSessionOptions,
          defaults
        )
      }
    : {
        sessionOptions: { ...defaults },
        chatSessionOptions: { ...defaults }
      }
  const nextLegacyLaunchInputs: LegacyLaunchInputs = legacyLaunchInputs
    ? {
        ...legacyLaunchInputs,
        sessionOptions: withLeaderLaunchSessionOptions(legacyLaunchInputs.sessionOptions, defaults),
        chatSessionOptions: withLeaderLaunchSessionOptions(
          legacyLaunchInputs.chatSessionOptions,
          defaults
        )
      }
    : {
        sessionOptions: { ...defaults },
        chatSessionOptions: { ...defaults }
      }
  return {
    launchInputs: nextLaunchInputs,
    legacyLaunchInputs: nextLegacyLaunchInputs
  }
}
