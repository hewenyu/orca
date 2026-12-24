import type { MenuItem } from 'nsh/desktop'
import { DEFAULT_WORKSPACE_STATUSES } from '../../../src/shared/workspace/status/workspace-status-defaults'
import type { Desktop } from '../shell/desktop'
import type { Workspace, Project } from '../shell/catalog'
export function treeMenu(app: Desktop, tree: Workspace): MenuItem[] {
  const edit = (patch: Record<string, unknown>) => app.run(app.editTree(tree, patch))
  return [
    { label: 'Open workspace', onSelect: () => app.select(tree.id) },
    { label: 'Rename…', onSelect: () => app.open({ kind: 'rename', tree }) },
    {
      label: tree.isPinned ? 'Unpin workspace' : 'Pin workspace',
      onSelect: () => edit({ isPinned: !tree.isPinned })
    },
    {
      label: tree.isUnread ? 'Mark as read' : 'Mark as unread',
      onSelect: () => edit({ isUnread: !tree.isUnread, acknowledgeAttention: !!tree.isUnread })
    },
    {
      label: 'Set status',
      submenu: DEFAULT_WORKSPACE_STATUSES.map((status) => ({
        label: status.label,
        checked: tree.workspaceStatus === status.id,
        onSelect: () => edit({ workspaceStatus: status.id })
      }))
    },
    { type: 'separator' },
    {
      label: 'Show in file manager',
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: tree.path }))
    },
    {
      label: 'Open in external editor',
      onSelect: () => app.run(app.client.call('shell.openInExternalEditor', { path: tree.path }))
    }
  ]
}
export function projectMenu(app: Desktop, project: Project): MenuItem[] {
  const items: MenuItem[] = [
    {
      label: project.kind === 'git' ? 'New worktree…' : 'New workspace…',
      onSelect: () => app.open({ kind: 'tree', project })
    },
    {
      label: 'Show in file manager',
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: project.path }))
    },
    { label: 'Refresh', onSelect: () => app.run(app.catalog.refresh()) },
    { type: 'separator' }
  ]
  if (project.groupId) {
    return [
      ...(project.path ? items : []),
      {
        label: 'Rename group…',
        onSelect: () =>
          app.open({
            kind: 'title',
            title: 'Rename group',
            initial: project.displayName,
            async save(name) {
              if (!name) {
                throw new Error('Enter a group name.')
              }
              await app.client.call('projectGroup.update', {
                groupId: project.groupId,
                updates: { name }
              })
              await app.catalog.refresh()
            }
          })
      }
    ]
  }
  return [
    ...items,
    {
      label: 'Remove from sidebar…',
      onSelect: () =>
        app.open({
          kind: 'confirm',
          title: 'Remove project?',
          description: `Remove ${project.displayName} and its workspaces from Sunshine? The project folder stays on disk.`,
          action: 'Remove',
          async run() {
            await app.client.call('repo.rm', { repo: `id:${project.id}` })
            await app.catalog.refresh()
          }
        })
    }
  ]
}
export function sidebarMenu(app: Desktop): MenuItem[] {
  const { prefs, catalog } = app
  return [
    {
      label: 'Group by project',
      checked: prefs.order() === 'project',
      onSelect: () => prefs.order.set('project')
    },
    {
      label: 'Group by status',
      checked: prefs.order() === 'status',
      onSelect: () => prefs.order.set('status')
    },
    {
      label: 'All workspaces',
      checked: prefs.order() === 'flat',
      onSelect: () => prefs.order.set('flat')
    },
    { type: 'separator' },
    {
      label: 'Collapse all projects',
      onSelect: () => prefs.collapsed.set(catalog.projects().map((p) => p.id))
    },
    { label: 'Expand all projects', onSelect: () => prefs.collapsed.set([]) },
    {
      label: 'Onboarding checklist',
      checked: prefs.onboarding(),
      onSelect: () => prefs.onboarding.update((v) => !v)
    }
  ]
}
