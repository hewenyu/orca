import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { OrcadRetainedMarker } from '../../shared/remote-runtime/orcad-lifecycle/orcad-retained-marker'

export type WslMoveProjectRef = { repoId: string } | { folderWorkspaceId: string }

export type WslMoveRetainedMark = {
  kind: 'repo' | 'folder'
  id: string
  marker: OrcadRetainedMarker | null
}

export type WslMoveLiveTerminal = {
  ptyId: string
  workspaceId: string
  paneKey: string | null
  worktreeId?: string | null
  title?: string
  wslDistro?: string | null
  foregroundAgent?: string | null
}

export type RowlessWslMovedProject = {
  kind: 'repo' | 'folder'
  id: string
  path: string
  displayName: string
}

export class WslMoveProjectFencedError extends Error {
  readonly code = 'wsl_move_in_progress'
  constructor(
    message: string | null = 'WSL move in progress',
    readonly hostDistro?: string | null
  ) {
    super(message ?? 'WSL move in progress')
    this.name = 'WslMoveProjectFencedError'
  }
}

export function wslMoveFenceVersion(): number {
  return 0
}
export function wslMoveProjectRefForWorkspace(_workspaceId: string): WslMoveProjectRef | null {
  return null
}
export function isWslMoveSourceHost(hostId: string | null | undefined): boolean {
  return !hostId || hostId === LOCAL_EXECUTION_HOST_ID
}
export function isLocalWslMoveRow(row: {
  connectionId?: string | null
  executionHostId?: string | null
}): boolean {
  return !row.connectionId && isWslMoveSourceHost(row.executionHostId)
}
export function isWslMoveProjectBlocked(..._args: unknown[]): boolean {
  return false
}
export function isWslMoveWorkspaceBlocked(..._args: unknown[]): boolean {
  return false
}
export function isWslMoveRepoBlocked(..._args: unknown[]): boolean {
  return false
}
export function isWslMoveFolderWorkspaceBlocked(..._args: unknown[]): boolean {
  return false
}
export function isWslMoveWorktreeBlocked(..._args: unknown[]): boolean {
  return false
}
export function wslMoveRepoBackoff(..._args: unknown[]): null {
  return null
}
export function isWslMoveCwdFenced(_cwd: string): boolean {
  return false
}
export function isWslMoveWindowWriteHeld(_windowId?: number): boolean {
  return false
}
export function isWslMoveProjectSessionFrozen(_ref: unknown): boolean {
  return false
}
export function isWslMoveWorkspaceSessionFrozen(_workspaceId: string): boolean {
  return false
}
export function hasWslMoveFrozenSessions(): boolean {
  return false
}
export function isWslMoveWorkspaceHostOwned(_workspaceId: string): boolean {
  return false
}
export function isWslMoveRepoHostOwned(_repo: unknown): boolean {
  return false
}
export function wslMoveHostDistro(_ref: unknown): string | null {
  return null
}
export function shouldDropWslMoveProjectUpdate(..._args: unknown[]): boolean {
  return false
}
export function assertWslMoveProjectWritable(..._args: unknown[]): void {}
export function assertWslMoveRepoWritable(..._args: unknown[]): void {}
export function assertWslMoveReposWritable(..._args: unknown[]): void {}
export function assertWslMoveHostSetupWritable(..._args: unknown[]): void {}
export function assertWslMoveHostSetupIdWritable(..._args: unknown[]): void {}
export function assertWslMoveWorkspaceWritable(..._args: unknown[]): void {}
export function assertWslMoveProjectGroupsDeletable(..._args: unknown[]): void {}
export function assertWslMoveAutomationRunsHere(..._args: unknown[]): void {}
export function withoutWslMovedRepos<T>(repos: T[]): T[] {
  return repos
}
export function withoutWslMovedFolderWorkspaces<T>(folders: T[]): T[] {
  return folders
}
export function withoutWslEmptiedProjectGroups<T>(groups: T, ..._rest: unknown[]): T {
  return groups
}
export function withoutWslMoveHostHeldAutomations<T>(listed: T, ..._rest: unknown[]): T {
  return listed
}
export function keepWslMoveFrozenSessionsForStore<T>(next: T, _prior?: T): T {
  return next
}
export function canProveRepoIdsNotWslMoved(): boolean {
  return true
}
export function mayBeWslMovedRepo(_repoId: string): boolean {
  return false
}
export function isRecordedWslMovedRepo(_repoId: string): boolean {
  return false
}
export function isRecordedWslMovedFolder(_folderId: string): boolean {
  return false
}
export function keepsWslMovedFolderSessions(_row: unknown): boolean {
  return false
}
export function rememberWslMovedChatRecord(_projects: readonly unknown[]): void {}
export function addRecordedWslMovedRepoIds(_ids: Set<string>): void {}
export function rowlessWslMovedProjectForWorkspace(
  _store: unknown,
  _workspaceId: string
): RowlessWslMovedProject | null {
  return null
}
export function liveRepoIdsWithRowlessWslMoved(
  store: { getRepos?: () => readonly { id: string }[] } | null | undefined
): Set<string> | null {
  const repos = store?.getRepos?.()
  return repos ? new Set(repos.map((repo) => repo.id)) : null
}
export function applyWslMoveRetainedMarks(..._args: unknown[]): number {
  return 0
}
export function removeWslMovedRows(..._args: unknown[]): number {
  return 0
}
