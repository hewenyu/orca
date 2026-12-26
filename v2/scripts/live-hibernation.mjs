import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'

export async function hibernationFixture(client, path) {
  const { worktrees } = await client.call('worktree.list')
  const tree = worktrees.find((w) => w.path === path)
  assert.ok(tree)
  const worktree = `id:${tree.id}`
  await client.call('settings.update', {
    agentStatusHooksEnabled: true,
    desktopExperiments: { agentHibernation: true, idleMinutes: 1 }
  })
  const tabId = randomUUID(),
    leafId = randomUUID()
  const paneKey = `${tabId}:${leafId}`
  const { terminal } = await client.call('terminal.create', {
    worktree,
    tabId,
    leafId,
    command:
      "codex --no-alt-screen 'Respond only with SUN_READY. Do not call tools or read files.'",
    startupCommandDelivery: 'shell-ready'
  })
  const current = async () =>
    (await client.call('agentStatus.getSnapshot')).find((row) => row.paneKey === paneKey)
  async function until(observe) {
    const start = Date.now()
    while (Date.now() - start < 150000) {
      const value = await observe()
      if (value) {
        return value
      }
      await delay(700)
    }
    throw new Error('Local Codex terminal did not complete the expected turn')
  }
  const first = await until(async () => {
    const row = await current()
    return row?.state === 'done' && row.providerSession?.id && row
  })
  const target = {
    worktreeId: tree.id,
    paneKey,
    ptyId: terminal.ptyId,
    receivedAt: first.receivedAt,
    sessionId: first.providerSession.id
  }
  assert.equal((await client.call('agentStatus.hibernate', target)).hibernated, false)
  const screen = async (handle) =>
    (await client.call('terminal.read', { terminal: handle, screen: true })).terminal.tail.join(' ')
  assert.match(await screen(terminal.handle), /SUN_READY/)
  console.log('PASS completed Codex terminal cannot sleep before idle interval')
  return {
    async verify() {
      const { snapshots } = await client.call('session.tabs.listAll')
      const view = snapshots.flatMap((s) => s.tabs).find((t) => t.parentTabId === tabId)
      assert.ok(view?.terminal)
      const { terminals } = await client.call('terminal.list', { worktree })
      const resumed = terminals.find((t) => t.handle === view.terminal)
      assert.ok(
        terminal.incarnationId &&
          resumed?.incarnationId &&
          resumed.incarnationId !== terminal.incarnationId,
        'Resume must start a new process even when the pane retains its PTY ID'
      )
      await until(async () => {
        const output = await screen(view.terminal)
        return output.includes('SUN_READY') && output.includes('Ask Codex')
      })
      const next = 'Respond only with SUN_AGAIN. Do not call tools or read files.'
      const receipt = await client.call('terminal.send', {
        terminal: view.terminal,
        expectedIncarnationId: resumed.incarnationId,
        text: next,
        enter: true
      })
      assert.equal(receipt.send.accepted, true)
      const row = await until(async () => {
        const r = await current()
        return (
          r?.state === 'done' &&
          !r.sessionBoundary &&
          r.stateStartedAt > first.stateStartedAt &&
          r.providerSession?.id &&
          r.mainAgent?.outcome === 'success' &&
          r
        )
      })
      assert.equal(row.providerSession?.id, first.providerSession.id)
      const reply = await screen(view.terminal)
      assert.ok(
        reply.split('SUN_AGAIN').length >= 3,
        'Expected both new prompt and reply after wake'
      )
      console.log(
        'PASS a new terminal resumed the same Codex provider session and answered another prompt'
      )
    }
  }
}
