import { expect, open, test } from 'nsh/test'
import { requireTestHome } from './isolated'

test('group a nested project, attach a live worktree and stage only its file', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { width: 1440, height: 900, network: 'live' })
  const wait = async (id: string) => {
    try {
      await app.waitFor(`id:${id}`, { timeout: 11000 })
    } catch (reason) {
      await app.screenshot('folder-failure.png')
      console.log('Waiting for', id, JSON.stringify(app.texts().slice(-32)))
      throw reason
    }
  }
  const press = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const shot = (name: string) => app.screenshot(`folder-${name}.png`)
  await wait('terminal')
  await press('add-project')
  await press('add-browse')
  await press('browse-Distribution')
  await app.waitUntil(() => app.shows('id:browse-Nested'))
  await press('group-folder')
  await press('nested-Nested')
  await wait('group-workspace-name')
  await shot('import')
  await press('confirm')
  await wait('folder-view')
  await wait('attach-Nested')
  await shot('empty')
  await app.press('id:project-Home >> id:workspace-My Workspace')
  await app.waitUntil(() => !app.shows('id:panel-folders'))
  await app.press('id:project-Distribution >> id:workspace-My Workspace')
  await press('panel-files')
  await wait('file-memo.txt')
  await press('panel-folders')
  expect(app.shows('id:attach-Sunshine')).toBe(false)
  await press('attach-Nested')
  await wait('workspace-name')
  await app.type('id:workspace-name', 'shipping')
  await press('confirm')
  await wait('workspace-shipping')
  await app.press('id:project-Distribution >> id:workspace-My Workspace')
  await press('panel-folders')
  await wait('attached-shipping')
  expect(app.shows('id:attached-main')).toBe(false)
  await shot('attached')
  await press('panel-checks')
  await press('attached-shipping')
  await app.waitUntil(
    () =>
      app
        .texts()
        .some((t) =>
          ['No supported remote', 'Uncommitted changes', 'No upstream configured'].includes(t)
        ),
    { timeout: 12000 }
  )
  await shot('checks')
  await press('folder-refresh')
  await press('panel-source')
  await wait('folder-untracked-Release.md')
  expect(app.texts().includes('Loading…')).toBe(false)
  expect(app.texts().includes('No supported remote')).toBe(false)
  await press('panel-files')
  await press('panel-source')
  await press('attached-shipping')
  await press('folder-untracked-Release.md')
  await wait('folder-staged-Release.md')
  await shot('source')
  await press('open-child-shipping')
  await press('panel-files')
  await wait('file-Release.md')
  await app.press('id:project-Distribution >> id:workspace-My Workspace')
  await app.rightClick('id:project-Distribution >> id:workspace-My Workspace')
  await app.chooseMenuItem('Pin workspace')
  await wait('pin-My Workspace')
  await press('panel-folders')
  await wait('attached-shipping')
  await shot('pinned')
}, 60000)

import type { Workspace } from '../desktop/shell/catalog'
import { attachedTrees } from '../desktop/folders/catalog'
import { sourceProjects, sidebarProjects } from '../desktop/folders/projects'

test('folder membership follows a live chain of instances, ignoring reused and archived paths', () => {
  const folder: Workspace = {
    id: 'folder:release',
    repoId: 'folder-workspace:group',
    path: '/tmp/group',
    displayName: 'Release',
    branch: '',
    isMainWorktree: false,
    isPinned: false,
    isUnread: false,
    isArchived: false,
    lastActivityAt: 0,
    comment: ''
  }
  const child = { ...folder, id: 'child', repoId: 'repo', instanceId: 'one' }
  const nested = { ...child, id: 'nested', instanceId: 'two' }
  const links = {
    'worktree:child': {
      childWorkspaceKey: 'worktree:child',
      childInstanceId: 'one',
      parentWorkspaceKey: folder.id,
      parentInstanceId: 'release'
    },
    'worktree:nested': {
      childWorkspaceKey: 'worktree:nested',
      childInstanceId: 'two',
      parentWorkspaceKey: 'worktree:child',
      parentInstanceId: 'one'
    }
  }
  const members = (tree: Workspace) =>
    attachedTrees(folder, [folder, tree, nested], links).map((row) => [row.tree.id, row.depth])
  expect(members(child)).toEqual([
    ['child', 0],
    ['nested', 1]
  ])
  expect(members({ ...child, isArchived: true })).toEqual([])
  expect(members({ ...child, instanceId: 'replacement' })).toEqual([])
  expect(members({ ...child, hostId: 'other' })).toEqual([])
  const group = {
    id: 'folder-workspace:group',
    groupId: 'group',
    path: folder.path,
    displayName: 'Distribution',
    kind: 'folder' as const
  }
  const subgroup = { ...group, id: 'sub', groupId: 'sub', projectGroupId: 'group' }
  const repo = {
    id: 'repo',
    path: '/other/repo',
    displayName: 'Git',
    kind: 'git' as const,
    projectGroupId: 'sub'
  }
  const adjacent = { ...repo, id: 'adjacent', path: '/tmp/group-two', projectGroupId: undefined }
  const all = [group, subgroup, repo, adjacent]
  expect(sourceProjects(group, all)).toEqual([repo])
  expect(sidebarProjects(all, [group.id]).map((row) => row.project.id)).toEqual([
    group.id,
    'adjacent'
  ])
})
