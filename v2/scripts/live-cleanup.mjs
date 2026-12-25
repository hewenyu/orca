import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function cleanupFixture(home, client, path, git) {
  const repo = (await client.call('repo.list')).repos.find((t) => t.path === path)
  for (const name of ['review', 'keep', 'dirty', 'approved']) {
    await client.call('worktree.create', {
      repo: `id:${repo.id}`,
      name,
      baseBranch: 'main',
      runHooks: false
    })
  }
  const trees = (await client.call('worktree.list')).worktrees
  const target = (name) => trees.find((t) => t.displayName === name).path
  const dirty = join(target('dirty'), 'README.md')
  await writeFile(dirty, 'Keep my edits')
  return {
    async during(child) {
      while (
        child.exitCode === null &&
        child.signalCode === null &&
        !existsSync(join(home, 'prefs-clean-confirm.png'))
      ) {
        await delay(20)
      }
      if (child.exitCode === null && child.signalCode === null) {
        await writeFile(join(target('review'), 'README.md'), 'Do not delete')
      }
    },
    async verify() {
      assert.equal(await readFile(dirty, 'utf8'), 'Keep my edits')
      assert.equal(existsSync(target('keep')), true)
      assert.equal(await readFile(join(target('review'), 'README.md'), 'utf8'), 'Do not delete')
      assert.equal(existsSync(target('approved')), false)
      git('show-ref', '--verify', 'refs/heads/approved')
      console.log(
        'PASS stale cleanup refused, unselected and dirty checkouts retained, selected branch kept'
      )
    }
  }
}
