import { tr } from '../i18n/language'
import { openExternal, editorLabel } from '../settings/editors'
import { requestRemove } from './remove'
import { folderIdOfSelector } from '../../../src/shared/workspace/identity/workspace-scope'
import type { MenuItem } from 'nsh/desktop'
import { DEFAULT_WORKSPACE_STATUSES } from '../../../src/shared/workspace/status/workspace-status-defaults'
import type { Desktop } from '../shell/desktop'
import type { Workspace, Project } from '../shell/catalog'
export function treeMenu(app: Desktop, tree: Workspace): MenuItem[] {
  const edit = (patch: Record<string, unknown>) => app.run(app.editTree(tree, patch))
  const actions: MenuItem[] = [
    { label: tr('Open workspace'), onSelect: () => app.select(tree.id) },
    { label: tr('Rename…'), onSelect: () => app.open({ kind: 'rename', tree }) },
    {
      label: tree.isPinned ? tr('Unpin workspace') : tr('Pin workspace'),
      onSelect: () => edit({ isPinned: !tree.isPinned })
    },
    {
      label: tree.isUnread ? tr('Mark as read') : tr('Mark as unread'),
      onSelect: () => edit({ isUnread: !tree.isUnread, acknowledgeAttention: !!tree.isUnread })
    },
    {
      label: tr('Set status'),
      submenu: DEFAULT_WORKSPACE_STATUSES.map((status) => ({
        label: status.label,
        checked: tree.workspaceStatus === status.id,
        onSelect: () => edit({ workspaceStatus: status.id })
      }))
    },
    { type: 'separator' },
    {
      label: tr('Show in file manager'),
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: tree.path }))
    },
    {
      label: tr('Open in {{name}}', { name: editorLabel(app) }),
      onSelect: () => app.run(openExternal(app, tree.path))
    }
  ]
  if (!tree.isMainWorktree || folderIdOfSelector(tree.id)) {
    actions.push(
      { type: 'separator' },
      { label: tr('Delete workspace…'), onSelect: () => requestRemove(app, tree) }
    )
  }
  return actions
}
export function projectMenu(app: Desktop, project: Project): MenuItem[] {
  const items: MenuItem[] = [
    {
      label: project.kind === 'git' ? tr('New worktree…') : tr('New workspace…'),
      onSelect: () => app.open({ kind: 'tree', project })
    },
    {
      label: tr('Show in file manager'),
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: project.path }))
    },
    { label: tr('Refresh'), onSelect: () => app.run(app.catalog.refresh()) },
    { type: 'separator' }
  ]
  if (project.groupId) {
    return [
      ...(project.path ? items : []),
      {
        label: tr('Rename group…'),
        onSelect: () =>
          app.open({
            kind: 'title',
            title: tr('Rename group'),
            initial: project.displayName,
            async save(name) {
              if (!name) {
                throw new Error(tr('Enter a group name.'))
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
    { label: tr('Project Settings'), onSelect: () => app.showProject(project.id) },
    {
      label: tr('Remove from sidebar…'),
      onSelect: () =>
        app.open({
          kind: 'confirm',
          title: tr('Remove project?'),
          description: tr(
            'Remove {{name}} and its workspaces from Sunshine? The project folder stays on disk.',
            { name: project.displayName }
          ),
          action: tr('Remove'),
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
      label: tr('Group by project'),
      checked: prefs.order() === 'project',
      onSelect: () => prefs.order.set('project')
    },
    {
      label: tr('Group by status'),
      checked: prefs.order() === 'status',
      onSelect: () => prefs.order.set('status')
    },
    {
      label: tr('All workspaces'),
      checked: prefs.order() === 'flat',
      onSelect: () => prefs.order.set('flat')
    },
    { type: 'separator' },
    {
      label: tr('Collapse all projects'),
      onSelect: () => prefs.collapsed.set(catalog.projects().map((p) => p.id))
    },
    { label: tr('Expand all projects'), onSelect: () => prefs.collapsed.set([]) },
    {
      label: tr('Onboarding checklist'),
      checked: prefs.onboarding(),
      onSelect: () => prefs.onboarding.update((v) => !v)
    }
  ]
}
