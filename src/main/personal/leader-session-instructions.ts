import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { normalizeAgentSlots, type AgentSlotInput } from '../../shared/personal/agent-slots'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import { parseWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import {
  personalOrchestrationService,
  type PersonalOrchestrationService
} from './personal-orchestration-service'

export type LeaderSessionStoreReader = {
  getRepo: (repoId: string) => { path: string } | undefined
  getFolderWorkspaces?: () => readonly { id: string; folderPath: string }[]
  getSettings: () => unknown
}

export function readPersonalAgentSlotsFromSettings(
  settings: unknown
): readonly AgentSlotInput[] | undefined {
  if (typeof settings === 'object' && settings !== null && 'personalAgentSlots' in settings) {
    return Array.isArray(settings.personalAgentSlots)
      ? normalizeAgentSlots(settings.personalAgentSlots)
      : undefined
  }
  return undefined
}

export function resolveRepoPathForStructuredSession(
  record: Pick<AgentSessionRecord, 'location'>,
  launchDirectory: string,
  store: Pick<LeaderSessionStoreReader, 'getRepo' | 'getFolderWorkspaces'>
): string {
  const { workspaceId, workspaceKind } = record.location
  if (workspaceKind === 'folder') {
    const parsed = parseWorkspaceKey(workspaceId)
    const folderId = parsed?.type === 'folder' ? parsed.folderWorkspaceId : workspaceId
    const folder = store.getFolderWorkspaces?.().find((entry) => entry.id === folderId)
    return folder?.folderPath || launchDirectory
  }
  const repoId = getRepoIdFromWorktreeId(workspaceId)
  const repo = repoId ? store.getRepo(repoId) : undefined
  return repo?.path || launchDirectory
}

export function resolveLeaderSessionInstructions(args: {
  record: Pick<AgentSessionRecord, 'sessionId' | 'location'>
  launchDirectory: string
  baseInstructions: string | null
  isLayer2Worker: boolean
  isBotHome: boolean
  isReadOnly: boolean
  store: LeaderSessionStoreReader
  orchestrationService?: Pick<PersonalOrchestrationService, 'getLeaderPromptForRepo'>
}): string | null {
  const {
    record,
    launchDirectory,
    baseInstructions,
    isLayer2Worker,
    isBotHome,
    isReadOnly,
    store,
    orchestrationService = personalOrchestrationService
  } = args

  if (isLayer2Worker || isBotHome || isReadOnly) {
    return baseInstructions
  }

  const repoPath = resolveRepoPathForStructuredSession(record, launchDirectory, store)
  const leaderPrompt = orchestrationService.getLeaderPromptForRepo(
    repoPath,
    readPersonalAgentSlotsFromSettings(store.getSettings())
  )
  if (!leaderPrompt) {
    return baseInstructions
  }
  return baseInstructions ? `${baseInstructions}\n\n${leaderPrompt}` : leaderPrompt
}
