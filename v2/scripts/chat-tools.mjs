import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { itemBlocks } from '../shared/agent-session/view/structured-agent-session-item-blocks.ts'
import { eventually } from './chat-fixture.mjs'

export async function verifyToolResults(app) {
  const output = 'ToolResultOnly 工具详情'
  for (const agent of ['codex', 'claude', 'antigravity']) {
    const chat = await app.create(agent)
    const calls = async () =>
      (await chat.history()).items.filter((row) => row.body.kind === 'tool-call')
    async function run(text) {
      await chat.done(await chat.send(text))
      return (await calls()).at(-1)
    }
    const first = await run('TOOL_REPORT')
    const again = await run('TOOL_REPORT')
    assert.notEqual(first.itemId, again.itemId)
    assert.equal(first.body.callId, again.body.callId)
    assert.equal(again.body.output.head, output)
    if (agent === 'codex') {
      assert.equal((await run('TOOL_EXIT')).body.state, 'failed')
      assert.equal((await run('TOOL_DENY')).body.state, 'failed')
      assert.equal((await run('TOOL_STREAM')).body.output.head, output)
      const row = await run('TOOL_LONG')
      const result = itemBlocks(row).blocks.find((block) => block.type === 'tool-result')
      assert.equal(result.fullOutputItemId, row.itemId)
      assert.equal(row.body.output.head, `preview\n${'a'.repeat(16374)}`)
      const { item } = await chat.read('item', { itemId: row.itemId })
      const full = `${row.body.output.head}🧭\n${output}`
      assert.deepEqual(item.body.output, {
        head: full,
        digest: createHash('sha256').update(full).digest('hex'),
        byteLength: Buffer.byteLength(full),
        truncated: false
      })
    }
    if (agent === 'antigravity') {
      const replies = async () =>
        (await chat.history()).items.filter((item) => item.body.role === 'assistant')
      const before = await replies()
      assert.equal((await run('TOOL_DENY')).body.state, 'failed')
      assert.deepEqual(await replies(), before)
      await chat.done(await chat.send('REFUSAL'), 'failure')
    }
    const request = await chat.send('TOOL_WAIT')
    await eventually(async () => (await calls()).at(-1)?.body.state === 'running', 'tool start')
    assert.ok((await chat.mutate('cancel')).ok)
    await chat.done(request, 'cancellation')
    const last = (await calls()).at(-1)
    assert.equal(last.body.state, 'failed')
    assert.equal(last.body.endedAs, 'interrupted')
    assert.deepEqual((await chat.read('item', { itemId: first.itemId })).item.body, first.body)
    await chat.stop()
  }
  console.log(
    'PASS tool output and full reads, nonzero exits, rejected commands, reused IDs and interrupted calls'
  )
}
