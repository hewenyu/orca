import { folderIdOfSelector } from '../../../src/shared/workspace/identity/workspace-scope'
import type { Desktop } from '../shell/desktop'
import { label, record, type Workspace } from '../shell/catalog'
import { tr } from '../i18n/language'

export function requestRemove(app: Desktop, tree: Workspace) {
  const folder = folderIdOfSelector(tree.id)
  if (tree.isMainWorktree && !folder) {
    return
  }
  const tabs = () => app.dock.layoutFor(tree.id)?.tabs ?? []
  async function remove() {
    const current = app.catalog.worktrees().find((w) => w.id === tree.id)
    if (
      !current ||
      current.instanceId !== tree.instanceId ||
      current.path !== tree.path ||
      (current.isMainWorktree && !folder) ||
      current.branch !== tree.branch
    ) {
      throw new Error(tr('The workspace changed. Try again.'))
    }
    if (
      tabs().some(
        (tab) =>
          app.documents.dirty().has(tab.entityId) ||
          app.drafts.busy(tab.entityId) ||
          app.drafts.dirty(tab.entityId) ||
          app.reviews.list(tab.id).some((row) => row.text.trim())
      )
    ) {
      throw new Error(tr('Save your changes before deleting this workspace.'))
    }
    const result = folder
      ? await app.client.call(
          'folderWorkspace.delete',
          { folderWorkspaceId: folder, requireUniqueId: true },
          120000
        )
      : await app.client.call(
          'worktree.rm',
          {
            worktree: `id:${tree.id}`,
            hostId: tree.hostId ?? 'local',
            deleteBranch: false,
            force: false,
            waitForBackgroundRemoval: true
          },
          120000
        )
    if (!record(result) || result[folder ? 'deleted' : 'removed'] !== true) {
      throw new Error(tr('Workspace removal was not confirmed. Refresh before trying again.'))
    }
    await app.catalog.refresh()
  }
  if (app.prefs.device.flag('confirmWorkspace') || tree.isPinned || tabs().length || folder) {
    app.open({
      kind: 'confirm',
      title: tr('Delete workspace?'),
      description: `${label(tree)}\n${tree.path}\n${tr(folder ? 'This removes the folder workspace and closes its sessions.' : 'This closes its sessions and deletes the checkout. The Git branch is kept.')}`,
      action: tr('Delete'),
      run: remove
    })
  } else {
    app.run(remove())
  }
}
