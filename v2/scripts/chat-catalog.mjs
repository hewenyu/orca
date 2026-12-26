import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isCatalog } from '../desktop/chat/wire.ts'

export async function verifyModelCatalog(app, events) {
  const { worktree } = app
  const list = async (fields) => {
    const data = await app.call('agentSession.modelCatalog', fields)
    assert.ok(isCatalog(data))
    return data
  }
  const request = { agent: 'codex', worktree }
  await writeFile(join(dirname(app.cwd), '.hold-catalog'), '')
  const first = await list(request)
  assert.equal(first.origin, 'unknown')
  assert.equal(first.listingInProgress, true)
  const order = []
  const read = async () => {
    const answer = await list({ ...request, waitForListing: true })
    order.push('catalog')
    return answer
  }
  const parallel = Promise.all(Array.from({ length: 4 }, read))
  await app.call('worktree.list')
  order.push('other')
  await writeFile(join(dirname(app.cwd), '.release-catalog'), '')
  const pages = await parallel
  assert.equal(order[0], 'other')
  for (const page of pages) {
    assert.deepEqual(page, pages[0])
  }
  const found = pages[0]
  assert.equal(found.origin, 'probe')
  assert.deepEqual(
    found.models.map((m) => m.id),
    ['codex-test', 'codex-small']
  )
  assert.equal(found.models[0].defaultEffort, 'medium')
  assert.deepEqual(
    found.models[0].efforts.map((e) => e.value),
    ['medium', 'high']
  )
  const launches = async () =>
    (await events('codex')).filter(
      (e) => e.event === 'launch' && e.args.includes('features.plugins=false')
    )
  assert.equal((await launches()).length, 1)
  const chat = await app.create('codex')
  const fields = { sessionId: chat.sessionId, agent: 'codex', waitForListing: true }
  assert.deepEqual(await list(fields), found)
  assert.equal((await list({ ...fields, agent: 'antigravity' })).origin, 'unknown')
  const next = await list({ ...fields, relist: true })
  assert.ok(next.fetchedAt > found.fetchedAt)
  assert.equal((await launches()).length, 2)
  assert.equal(
    (await events('codex')).some((e) => e.msg?.method === 'thread/start'),
    false
  )
  assert.equal((await chat.history()).items.length, 0)
  const claude = await list({ agent: 'claude', worktree, waitForListing: true })
  assert.deepEqual(
    claude.models.map((m) => m.id),
    ['claude-test-1', 'quality']
  )
  assert.equal(claude.models[0].isDefault, true)
  assert.deepEqual(
    claude.models[0].efforts.map((e) => e.value),
    ['low', 'high']
  )
  assert.equal(
    (await events('claude')).some((e) => e.msg?.type === 'user'),
    false
  )
  const agy = { agent: 'antigravity', worktree, waitForListing: true }
  const rows = await list(agy)
  assert.deepEqual(
    rows.models.map((m) => m.id),
    ['agy-test']
  )
  const dir = join(dirname(app.cwd), 'catalog workspace')
  await mkdir(dir)
  await writeFile(join(dir, 'fail-listing'), '')
  await app.call('repo.add', { path: dir })
  assert.equal((await list({ ...agy, worktree: dir })).origin, 'unknown')
  assert.deepEqual(await list(agy), rows)
  assert.equal((await events('agy')).filter((e) => e.event === 'listing').length, 2)
  assert.equal(
    (await events('agy')).some((e) => e.msg?.method === 'session/new'),
    false
  )
  assert.ok((await chat.mutate('setOption', { key: 'model', value: next.models[1].id })).ok)
  await chat.done(await chat.send('catalog choice'))
  const sent = (await events('codex')).findLast((e) => e.msg?.method === 'turn/start')
  assert.equal(sent.msg.params.model, 'codex-small')
  await chat.stop()
  console.log(
    'PASS team and chat model discovery before sending, pagination, scoped cache, concurrent waiters, relist and first-turn choice'
  )
}
