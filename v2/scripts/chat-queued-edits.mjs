import assert from 'node:assert/strict'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { agentSessionSendBodyFingerprint } from '../shared/agent-session/requests/structured-agent-session-send-mutation.ts'
import { message, operation } from './chat-fixture.mjs'

export async function verifyQueuedEdits(app, events) {
  const { capabilities } = await app.call('status.get')
  for (const field of ['image', 'skills']) {
    assert.ok(capabilities.includes(`agent-session.queued-message-${field}-edit.v1`))
  }
  const chat = await app.create('codex')
  const other = await app.create('claude')
  const dir = join(app.cwd, '.agents', 'skills', 'revise')
  const skill = { name: 'revise', path: join(dir, 'SKILL.md') }
  await mkdir(dir, { recursive: true })
  await writeFile(skill.path, '---\nname: revise\ndescription: Queue fixture\n---\n')
  const png = await readFile(join(import.meta.dirname, '../brand/favicon.png'))
  const image = async (sessionId, name) => {
    const call = (method, p) => app.call(`agentSessionAttachment.${method}`, p)
    const { uploadId } = await call('uploadStart', { sessionId, name, byteLength: png.length })
    await call('uploadAppend', { uploadId, offset: 0, contentBase64: png.toString('base64') })
    const { path } = await call('uploadCommit', { uploadId })
    return { type: 'image-ref', path }
  }
  const first = await image(chat.sessionId, 'first.png')
  const last = await image(chat.sessionId, 'last.png')
  const foreign = await image(other.sessionId, 'other.png')
  await chat.send('HOLD')
  const original = {
    ...message(''),
    blocks: [first, { type: 'text', text: 'before' }, last],
    skills: [skill]
  }
  const messageId = await chat.send('', operation(), 'queue-if-active', { body: original })
  const stored = async () =>
    (await chat.history()).queuedMessages.find((row) => row.id === messageId).body
  const fingerprint = (body) => agentSessionSendBodyFingerprint(chat.sessionId, body)
  const edit = (body, fields) =>
    chat.mutate('queuedMessageUpdate', {
      messageId,
      expectedBodyFingerprint: fingerprint(body),
      ...fields
    })
  assert.equal((await edit(original, { text: 'before' })).value.status, 'unchanged')
  const inline = { ...message(''), blocks: [first, { type: 'text', text: 'after $revise' }, last] }
  const changed = await edit(original, { text: 'after $revise' })
  assert.equal(changed.value.fingerprint, fingerprint(inline))
  assert.deepEqual(await stored(), inline)
  assert.equal((await edit(original, { text: 'after $revise' })).value.status, 'unchanged')
  assert.equal((await edit(original, { text: 'race' })).value.status, 'changed')
  for (const images of [
    [foreign],
    [{ ...first, path: join(app.cwd, 'README.md') }],
    [{ ...first, url: 'unexpected' }]
  ]) {
    const refused = await edit(inline, { text: 'invalid', images })
    assert.equal(refused.refusal.code, 'agent_session_operation_invalid')
    assert.deepEqual(await stored(), inline)
  }
  const plain = message('prompt')
  assert.equal(
    (await edit(inline, { text: 'prompt', images: [], skills: [] })).value.status,
    'updated'
  )
  assert.deepEqual(await stored(), plain)
  const final = { text: 'next $revise', images: [last, first], skills: [skill, skill] }
  assert.equal((await edit(plain, final)).value.status, 'updated')
  assert.equal((await edit(plain, final)).value.status, 'unchanged')
  await chat.send('finish', operation(), null)
  await chat.done(messageId)
  const sent = (await events('codex')).findLast((e) => e.msg?.method === 'turn/start').msg.params
  assert.deepEqual(sent.input, [
    { type: 'text', text: final.text, text_elements: [] },
    { type: 'localImage', path: last.path },
    { type: 'localImage', path: first.path },
    { type: 'skill', ...skill }
  ])
  await chat.stop()
  await other.stop()
  await unlink(skill.path)
  console.log(
    'PASS queued edit replay and conflict, in-place text, attachment ownership, removal and the final image and skill order'
  )
}
