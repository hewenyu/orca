import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { eventually } from './chat-fixture.mjs'

export async function verifyTerminalStop(app, invoke) {
  const { worktree } = app
  const other = join(dirname(app.cwd), 'Second test workspace')
  await mkdir(other)
  await app.call('repo.add', { path: other })
  const secondId = (await app.call('worktree.list')).worktrees.find((w) => w.path === other).id
  const second = `id:${secondId}`
  const create = async (scope, fields = {}) =>
    (await app.call('terminal.create', { worktree: scope, ...fields })).terminal
  const live = async (scope) =>
    (await app.call('terminal.list', { worktree: scope })).terminals.map((t) => t.ptyId).sort()
  const read = async (terminal) =>
    (await app.call('terminal.read', { terminal, screen: true })).terminal.tail
  const print = async (terminal, word) => {
    await app.call('terminal.send', { terminal, text: `printf 'CHECK-%s\\n' ${word}`, enter: true })
    await eventually(async () => (await read(terminal)).includes(`CHECK-${word}`), 'shell output')
  }
  const tabId = randomUUID()
  const a = await create(worktree, { tabId, leafId: randomUUID() })
  const b = await create(worktree)
  const c = await create(second)
  try {
    const exact = (fields) =>
      app.call('terminal.stopExact', {
        worktree,
        expectedPtyIds: [a.ptyId],
        targetOnly: true,
        ...fields
      })
    await assert.rejects(exact({ targetOnly: false }), /selection changed/)
    await assert.rejects(exact({ expectedIncarnationId: randomUUID() }), /selection changed/)
    await assert.rejects(exact({ expectedPtyIds: [c.ptyId] }), /selection changed/)
    await assert.rejects(exact({ expectedPtyIds: [a.ptyId, b.ptyId] }), /exactly one/)
    await assert.rejects(exact({ expectedPtyIds: [] }), /exactly one/)
    await assert.rejects(exact({ worktreeId: secondId }), /workspace/)
    await assert.rejects(
      app.call('terminal.stop', { worktree, handle: c.ptyId }),
      /selection changed/
    )
    await assert.rejects(
      app.call('terminal.stop', { worktree, terminal: a.ptyId, handle: b.ptyId }),
      /single terminal/
    )
    await assert.rejects(app.call('terminal.stop', { worktree, handle: '' }), /single terminal/)
    await assert.rejects(app.call('terminal.stop', { worktree: '' }), /workspace/)
    assert.deepEqual(await live(worktree), [a.ptyId, b.ptyId].sort())
    assert.deepEqual(await live(second), [c.ptyId])
    await print(a.ptyId, 'history')
    const single = await exact({ keepHistory: true, expectedIncarnationId: a.incarnationId })
    assert.equal(single.stopped, 1)
    assert.equal(single.postStopVerified, true)
    assert.deepEqual(single.stoppedPtyIds, [a.ptyId])
    assert.deepEqual(single.remainingLivePtyIds, [b.ptyId])
    assert.ok((await read(a.ptyId)).includes('CHECK-history'))
    const layouts = (await app.call('layout.subscribe')).workspaces
    const layout = layouts.find((ws) => ws.key === worktree.slice(3)).layout
    const pane = layout.tabs.find((t) => t.id === tabId).terminal.panes[0]
    assert.equal(pane.status, 'sleeping')
    assert.equal(pane.ptyId, undefined)
    await print(b.ptyId, 'sibling')
    const d = await create(worktree)
    const all = invoke('terminal', ['stop', '--worktree', worktree], 0)
    assert.equal(all.postStopVerified, true)
    assert.deepEqual(all.stoppedPtyIds, [b.ptyId, d.ptyId].sort())
    assert.deepEqual(await live(worktree), [])
    assert.deepEqual(await live(second), [c.ptyId])
    await print(c.ptyId, 'other')
    const last = await exact({ worktree: second, expectedPtyIds: [c.ptyId], targetOnly: false })
    assert.equal(last.postStopVerified, true)
    assert.deepEqual(await live(second), [])
    console.log(
      'PASS scoped terminal stop, stale selections, retained scrollback, sleeping pane and unaffected neighbors'
    )
  } finally {
    for (const scope of [worktree, second]) {
      for (const terminal of await live(scope)) {
        await app.call('terminal.stop', { terminal })
      }
    }
  }
}
