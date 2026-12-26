import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket from 'ws'
import { RuntimeRpcClient } from '../desktop/runtime.ts'

export async function connectDesktop(url, headers) {
  const socket = new WebSocket(url, { headers })
  await once(socket, 'open', { signal: AbortSignal.timeout(5000) })
  const messages = on(socket, 'message', { close: ['close'] })
  return new RuntimeRpcClient({
    async read() {
      const next = await messages.next()
      if (next.done) {
        return null
      }
      const [bytes, binary] = next.value
      return binary ? bytes : bytes.toString()
    },
    async write(data) {
      socket.send(data)
    },
    async close() {
      socket.close()
    }
  })
}

export async function verifyDraftProtection(client, url, headers, repo) {
  const { worktree } = await client.call('worktree.create', {
    repo: `id:${repo}`,
    name: 'draft-workspace',
    baseBranch: 'HEAD',
    runHooks: false
  })
  const read = async () =>
    (await client.call('workspaceCleanup.report')).candidates.find(
      (item) => item.worktreeId === worktree.id
    )
  const blocked = async () => Boolean((await read()).blockers?.includes('dirty-editor-buffer'))
  const peer = await connectDesktop(url, headers)
  const report = async (connection, reporterId, worktreeIds) => {
    const answer = await connection.call('workspaceCleanup.reportUnsavedEditors', {
      reporterId,
      worktreeIds
    })
    assert.equal(answer.recorded, true)
  }
  const ids = [worktree.id]
  try {
    assert.equal(await blocked(), false)
    await report(peer, 'one', ids)
    await report(peer, 'two', ids)
    await report(peer, 'one', [])
    assert.equal(await blocked(), true)
    await assert.rejects(
      client.call('workspaceCleanup.removeReviewed', {
        ...(await read()),
        fingerprint: 'intentionally-invalid-review'
      }),
      /unsaved|draft/i
    )
    await report(client, 'two', ids)
    await report(peer, 'two', [])
    assert.equal(await blocked(), true)
    await report(peer, 'one', ids)
    await report(client, 'two', [])
    assert.equal(await blocked(), true)
  } finally {
    peer.close()
  }
  for (let i = 0; i < 20 && (await blocked()); i++) {
    await delay(50)
  }
  assert.equal(await blocked(), false)
  console.log('PASS unsaved draft protection across workspaces, reporters and connection closure')
}

export async function verifySession(client, other, repoId, worktreeId) {
  const current = await client.call('session.get')
  await assert.rejects(
    other.call('session.patch', { patch: { activeRepoId: null } }),
    /session.get/
  )
  await other.call('session.get')
  await assert.rejects(
    client.call('session.patch', { patch: { terminalTopologyRevisionByRepoId: {} } })
  )
  for (const view of [
    { editorDrafts: { [worktreeId]: { readme: { filePath: 'wrong' } } } },
    { terminalRows: { tab: { title: 'test', generation: -1 } } },
    { browserTabs: { [worktreeId]: { tab: { id: 'wrong' } } } },
    { panes: { tab: { activeLeafId: 42 } } }
  ]) {
    await assert.rejects(
      client.call('session.patch', { patch: {}, view: { workspaces: [worktreeId], ...view } })
    )
  }
  await assert.rejects(client.call('session.set', { state: {} }))
  await assert.rejects(client.call('session.patch', { patch: { activeTabId: 42 } }))
  await assert.rejects(client.call('session.patch', { hostId: 'other', patch: {} }))
  await assert.rejects(
    client.call('session.patchEntries', {
      fields: {},
      entries: { activeRepoId: { set: {}, remove: [] } }
    })
  )
  assert.equal(
    (
      await client.call('session.set', {
        state: { ...current, activeRepoId: repoId, activeWorktreeId: worktreeId },
        view: { workspaces: [worktreeId], terminalRows: { legacy: { title: 'Shell' } } }
      })
    ).status,
    'applied'
  )
  await assert.rejects(other.call('session.set', { state: current }), /session.get/)
  const loaded = await other.call('session.get')
  assert.equal(loaded.activeRepoId, repoId)
  assert.equal(loaded.activeWorktreeId, worktreeId)
  const stamp = Date.now()
  assert.equal(
    (
      await other.call('session.patchEntries', {
        fields: {},
        entries: { lastVisitedAtByWorktreeId: { set: { [worktreeId]: stamp }, remove: [] } }
      })
    ).status,
    'applied'
  )
  assert.equal(
    (await other.call('session.patch', { patch: { activeWorktreeId: null } })).status,
    'applied'
  )
  const updated = await client.call('session.get')
  assert.equal(updated.activeWorktreeId, null)
  assert.equal(updated.lastVisitedAtByWorktreeId[worktreeId], stamp)
  assert.equal((await client.call('session.flush')).ok, true)
  console.log('PASS session write, patch, entry update, flush and stale writer refusal')
}

export async function verifyBackpressure(url, headers, until) {
  const client = await connectDesktop(url, headers)
  try {
    let disconnected
    client.onDisconnect = (error) => {
      disconnected = error
    }
    let ready = false
    const stop = client.subscribe(
      'terminal.multiplex',
      {},
      (event) => {
        ready = event.type === 'ready'
      },
      (error) => {
        throw error
      }
    )
    await until(() => ready, 'multiplex before queue overflow')
    const flushed = Promise.allSettled(
      Array.from({ length: 1024 }, () => client.call('status.get'))
    )
    await stop()
    assert.match(disconnected?.message ?? '', /backlog exceeded/)
    assert.ok((await flushed).every((r) => r.status === 'rejected'))
  } finally {
    client.close()
  }
  const next = await connectDesktop(url, headers)
  try {
    let ready = false
    const stop = next.subscribe(
      'terminal.multiplex',
      {},
      (event) => {
        ready = event.type === 'ready'
      },
      (error) => {
        throw error
      }
    )
    await until(() => ready, 'multiplex after queue overflow')
    await stop()
    assert.ok((await next.call('status.get')).pid)
  } finally {
    next.close()
  }
  console.log('PASS full write queue releases the multiplex connection and permits resubscription')
}
