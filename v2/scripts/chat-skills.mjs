import assert from 'node:assert/strict'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isCommand } from '../desktop/chat/wire.ts'
import { message, operation } from './chat-fixture.mjs'

export async function verifyCodexSkills(app, home, events) {
  const chat = await app.create('codex')
  const list = async () => {
    const { commands } = await chat.read('commands')
    assert.ok(commands.every(isCommand))
    assert.deepEqual(
      commands.filter((row) => row.kind === 'command').map((row) => row.name),
      ['clear', 'compact']
    )
    return commands.filter((row) => row.kind === 'skill')
  }
  const writeSkill = async (dir, name) => {
    const root = join(dir, '.agents', 'skills', name)
    const path = join(root, 'SKILL.md')
    await mkdir(root, { recursive: true })
    await writeFile(path, `---\nname: ${name}\ndescription: Fixture\n---\nInstructions\n`)
    return { name, path }
  }
  const user = await writeSkill(home, 'review')
  const project = await writeSkill(app.cwd, 'review')
  const disabled = await writeSkill(app.cwd, 'disabled')
  const frames = async (method) =>
    (await events('codex')).filter((e) => e.msg?.method === method).map((e) => e.msg.params)
  const threads = (await frames('thread/start')).length
  const cold = await Promise.all([list(), list(), list()])
  const expected = [user, project].map((pick) => ({
    ...pick,
    kind: 'skill',
    description: 'Short description'
  }))
  assert.deepEqual(cold, [expected, expected, expected])
  assert.equal((await frames('skills/list')).length, 1)
  assert.equal((await frames('thread/start')).length, threads)

  const send = (text, skills, delivery = 'queue-if-active') =>
    chat.send(text, operation(), delivery, { body: { ...message(text), skills } })
  const picked = async (method = 'turn/start') =>
    (await frames(method)).at(-1).input.filter((block) => block.type === 'skill')
  await chat.done(
    await send('Run $review, $disabled', [
      project,
      project,
      disabled,
      { name: 'review', path: join(app.cwd, 'wrong.md') }
    ])
  )
  assert.deepEqual(await picked(), [{ type: 'skill', ...project }])
  assert.deepEqual(await list(), expected)
  assert.equal((await frames('skills/list')).length, 2)
  await chat.done(await send('Run $review-next $review_2 $review:v2', [user]))
  assert.deepEqual(await picked(), [])

  const running = await chat.send('HOLD')
  const queued = await send('queued $review', [project])
  assert.equal((await chat.wait(queued, 0)).stage, 'queued')
  const steer = await send('now $review!', [user], null)
  await chat.done(queued)
  assert.equal((await chat.wait(running)).outcome, 'success')
  assert.equal((await chat.wait(steer)).outcome, 'success')
  assert.deepEqual(await picked('turn/steer'), [{ type: 'skill', ...user }])
  assert.deepEqual(await picked(), [{ type: 'skill', ...project }])

  await unlink(project.path)
  await unlink(user.path)
  await chat.done(await chat.send('REFRESH_SKILLS'))
  assert.deepEqual(await list(), [])
  assert.equal((await frames('skills/list')).at(-1).forceReload, true)
  await chat.done(await send('Run $review', [project]))
  assert.deepEqual(await picked(), [])

  const marker = join(app.cwd, '.unsupported-skills')
  await unlink(disabled.path)
  await writeFile(marker, '')
  const legacy = await writeSkill(app.cwd, 'old-server')
  await chat.done(await chat.send('REFRESH_SKILLS'))
  assert.deepEqual(
    (await list()).map((row) => row.path),
    [legacy.path]
  )
  await unlink(marker)
  await unlink(legacy.path)
  await chat.stop()
  console.log(
    'PASS Codex cold and live skills, scoped picks, queue, steering, invalidation and old server fallback'
  )
}
