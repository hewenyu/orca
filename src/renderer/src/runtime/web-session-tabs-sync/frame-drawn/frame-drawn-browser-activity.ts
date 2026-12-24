import type { ReadyBrowserSurface, WebSessionTabsSyncState } from '../state'

export function clearPendingBrowserActivity(_environmentId?: string, _worktreeId?: string): void {}

export function replacePendingBrowserActivity(
  _environmentId: string,
  _worktreeId: string,
  _unmatched: Iterable<ReadyBrowserSurface>
): void {}

export function applyPendingBrowserActivity(
  _state: WebSessionTabsSyncState,
  _environmentId: string,
  _drawnWorktrees: ReadonlySet<string>
): void {}
