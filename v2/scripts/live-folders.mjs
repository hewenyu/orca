import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function folderFixture(home, client, git) {
  const parent = join(home, 'Distribution')
  const nested = join(parent, 'Nested')
  await mkdir(parent)
  await writeFile(join(parent, 'memo.txt'), 'Remember the release notes')
  git('clone', '--quiet', '--no-hardlinks', '.', nested)
  git('-C', nested, 'remote', 'remove', 'origin')
  let tree
  return {
    async during(child) {
      while (
        child.exitCode === null &&
        child.signalCode === null &&
        !existsSync(join(home, 'folder-attached.png'))
      ) {
        await delay(70)
      }
      if (!existsSync(join(home, 'folder-attached.png'))) {
        return
      }
      const { worktrees } = await client.call('worktree.list')
      const { workspaceLineage } = await client.call('worktree.lineageList')
      const { folderWorkspaces } = await client.call('folderWorkspace.list')
      const folder = folderWorkspaces.find((f) => f.folderPath === parent)
      const attached = Object.values(workspaceLineage).filter(
        (link) => link.parentInstanceId === folder.id
      )
      assert.equal(attached.length, 1)
      tree = worktrees.find(
        (row) => row.instanceId === attached[0].childInstanceId && row.displayName === 'shipping'
      )
      assert.ok(tree?.instanceId)
      assert.ok(tree.path.startsWith(`${home}/`))
      await writeFile(join(tree.path, 'Release.md'), 'Ready to ship\n')
      await writeFile(join(nested, 'Release.md'), 'Other project\n')
    },
    async verify() {
      const { folderWorkspaces } = await client.call('folderWorkspace.list')
      const active = folderWorkspaces.find(
        (folder) => folder.folderPath === parent && folder.isPinned
      )
      assert.ok(active)
      const { workspaceLineage } = await client.call('worktree.lineageList')
      const link = workspaceLineage[`worktree:${tree.id}`]
      assert.equal(link.childInstanceId, tree.instanceId)
      assert.equal(link.parentInstanceId, active.id)
      const session = await client.call('session.get')
      assert.equal(session.activeWorkspaceKey, `folder:${active.id}`)
      assert.equal(session.activeWorktreeId, `folder:${active.id}`)
      assert.equal(git('-C', tree.path, 'show', ':Release.md').toString(), 'Ready to ship\n')
      assert.equal(git('-C', nested, 'diff', '--cached', '--name-only').toString(), '')
      assert.equal(git('diff', '--cached', '--name-only').toString(), '')
      console.log('PASS folder selection, lineage and independent indexes')
    }
  }
}
