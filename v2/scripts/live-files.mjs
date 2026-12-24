import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function verifyExplorer(client, home, worktree) {
  assert.match(home, /\/sunshine-live-[\w-]+$/)
  const root = join(home, 'repo')
  assert.equal(worktree.path, root)
  const entry = (relativePath, action) =>
    client.call('shell.fileOperation', {
      worktree: `id:${worktree.id}`,
      expectedExecutionHostId: 'local',
      relativePath,
      action
    })
  for (const path of ['../repo', '/', '.git', 'src/.git/HEAD']) {
    await assert.rejects(entry(path, { kind: 'move' }))
  }
  if (process.getuid?.() !== 0) {
    const child = join(root, 'private', 'child')
    await mkdir(child, { recursive: true, mode: 0o700 })
    await chmod(child, 0)
    try {
      await assert.rejects(entry('private', { kind: 'move' }))
    } finally {
      await chmod(child, 0o700)
    }
  }
  const folder = '工作 目录'
  await mkdir(join(root, folder))
  const { revision } = await entry(folder, { kind: 'inspect' })
  const first = `${folder}/a.txt`
  const second = `${folder}/b.txt`
  await writeFile(join(root, first), 'first')
  const { identity } = await entry(first, { kind: 'rename', destination: second })
  await rename(join(root, second), join(root, first))
  await writeFile(join(root, second), 'replacement')
  await assert.rejects(
    entry(second, { kind: 'rename', destination: 'unrelated', expected: identity }),
    /replaced/
  )
  assert.equal(await readFile(join(root, second), 'utf8'), 'replacement')
  const saved = await entry(folder, { kind: 'move' })
  await assert.rejects(entry('unrelated', { kind: 'restore', id: saved.id }))
  const restored = await entry(folder, { kind: 'restore', id: saved.id })
  await writeFile(join(root, second), 'edited since restore')
  await assert.rejects(entry(folder, { kind: 'move', expected: restored.revision }), /changed/)
  await entry(second, { kind: 'move' })
  const original = await entry(first, { kind: 'move' })
  await writeFile(join(root, first), 'new')
  await assert.rejects(entry(first, { kind: 'restore', id: original.id }))
  assert.equal(await readFile(join(root, first), 'utf8'), 'new')
  await entry(first, { kind: 'move' })
  await entry(first, { kind: 'restore', id: original.id })
  assert.equal(await readFile(join(root, first), 'utf8'), 'first')
  await entry(first, { kind: 'move' })
  await entry(folder, { kind: 'move', expected: revision })
  await symlink(home, join(root, 'outside'))
  await assert.rejects(entry('outside/Trash', { kind: 'move' }))
  await entry('outside', { kind: 'move' })
  console.log(
    'PASS Linux explorer protects renamed and restored items, child edits, linked paths and nested undo'
  )
}
