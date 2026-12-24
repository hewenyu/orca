export type WorktreeBrowserClientPageCloseHost = {
  getRuntimeId(): string
}

export function closeClientHostedBrowserPagesForWorktree(
  _runtime: WorktreeBrowserClientPageCloseHost,
  _worktreeId: string
): void {}
