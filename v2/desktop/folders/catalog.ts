import { tr } from '../i18n/language'
import {
  folderWorkspaceRepoId,
  folderWorkspaceToWorktree
} from '../../../src/shared/folder-workspaces/folder-workspace-worktree'
import type { FolderWorkspace } from '../../../src/shared/folder-workspaces/folder-workspace-types'
import {
  folderIdOfSelector,
  workspaceKeyOfRow,
  worktreeWorkspaceKey
} from '../../../src/shared/workspace/identity/workspace-scope'
import type { RuntimeRpcClient } from '../runtime'
import type { Project, Workspace } from '../shell/catalog'
import { record, records } from '../shell/records'

function local(item: Record<string, unknown>) {
  return (
    !item.connectionId &&
    (!item.executionHostId || item.executionHostId === 'local') &&
    (!item.hostId || item.hostId === 'local')
  )
}

function isFolder(row: unknown): row is FolderWorkspace {
  return (
    record(row) &&
    local(row) &&
    typeof row.id === 'string' &&
    typeof row.name === 'string' &&
    typeof row.folderPath === 'string' &&
    typeof row.projectGroupId === 'string' &&
    typeof row.isArchived === 'boolean' &&
    typeof row.isPinned === 'boolean' &&
    typeof row.isUnread === 'boolean'
  )
}

export async function folderCatalog(client: RuntimeRpcClient) {
  const [groups, folders] = await Promise.all([
    client.call('projectGroup.list'),
    client.call('folderWorkspace.list')
  ])
  if (
    !record(groups) ||
    !Array.isArray(groups.groups) ||
    !record(folders) ||
    !Array.isArray(folders.folderWorkspaces)
  ) {
    throw new Error(tr('Could not load folder workspaces.'))
  }
  const trees = folders.folderWorkspaces.filter(isFolder).map(folderWorkspaceToWorktree)
  const projects: Project[] = records(groups.groups).flatMap((group) => {
    if (!local(group) || typeof group.id !== 'string' || typeof group.name !== 'string') {
      return []
    }
    const id = folderWorkspaceRepoId(group.id)
    const path =
      typeof group.parentPath === 'string'
        ? group.parentPath
        : trees.find((w) => w.repoId === id)?.path
    return [
      {
        id,
        groupId: group.id,
        projectGroupId: typeof group.parentGroupId === 'string' ? group.parentGroupId : undefined,
        displayName: group.name,
        kind: 'folder',
        path: path ?? ''
      }
    ]
  })
  const links = trees.length ? await client.call('worktree.lineageList') : undefined
  const lineage = record(links) && record(links.workspaceLineage) ? links.workspaceLineage : {}
  return { projects, trees, lineage }
}

export function attachedTrees(
  parent: Workspace | undefined,
  trees: Workspace[],
  lineage: Record<string, unknown>
) {
  if (!parent || !folderIdOfSelector(parent.id)) {
    return []
  }
  const children = new Map<string, { row: Workspace; at: number }[]>()
  const owners = new Map<string, Workspace>(trees.map((row) => [workspaceKeyOfRow(row.id), row]))
  for (const row of trees) {
    if (row.isArchived || !row.instanceId || (row.hostId && row.hostId !== 'local')) {
      continue
    }
    const key = worktreeWorkspaceKey(row.id)
    const link = lineage[key]
    if (
      !record(link) ||
      link.childWorkspaceKey !== key ||
      link.childInstanceId !== row.instanceId ||
      typeof link.parentWorkspaceKey !== 'string' ||
      !link.parentInstanceId
    ) {
      continue
    }
    const owner =
      link.parentWorkspaceKey === parent.id ? parent : owners.get(link.parentWorkspaceKey)
    if (!owner || link.parentInstanceId !== (folderIdOfSelector(owner.id) ?? owner.instanceId)) {
      continue
    }
    const group = children.get(owner.id) ?? []
    group.push({ row, at: typeof link.createdAt === 'number' ? link.createdAt : 0 })
    children.set(owner.id, group)
  }
  const seen = new Set<string>()
  const members: { tree: Workspace; depth: number }[] = []
  function visit(id: string, depth: number) {
    if (seen.has(id)) {
      return
    }
    seen.add(id)
    for (const { row } of (children.get(id) ?? []).sort((a, b) => a.at - b.at)) {
      members.push({ tree: row, depth })
      visit(row.id, depth + 1)
    }
  }
  visit(parent.id, 0)
  return members
}

export function editWorkspace(
  client: RuntimeRpcClient,
  tree: Workspace,
  patch: Record<string, unknown>
) {
  const folderWorkspaceId = folderIdOfSelector(tree.id)
  if (!folderWorkspaceId) {
    return client.call('worktree.set', { worktree: `id:${tree.id}`, ...patch })
  }
  const { displayName, ...updates } = patch
  delete updates.acknowledgeAttention
  if (displayName !== undefined) {
    updates.name = displayName
  }
  return client.call('folderWorkspace.update', {
    folderWorkspaceId,
    requireUniqueId: true,
    updates
  })
}
