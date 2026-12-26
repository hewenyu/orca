import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { buildAiVaultResumeCommand } from '../shared/ai-vault/resume/ai-vault-resume-command.ts'
import { sessions } from '../desktop/vault/records.ts'

export async function verifyProviderHistory(app, home) {
  const { cwd, call } = app
  const examples = []
  async function fixture(agent, name, folder, pattern, rows) {
    const sessionId = randomUUID()
    const filePath = join(home, folder, pattern.replace('UUID', sessionId))
    await mkdir(dirname(filePath), { recursive: true })
    const text = rows(sessionId)
      .map((row) => JSON.stringify(row))
      .join('\n')
    await writeFile(filePath, filePath.endsWith('.zst') ? zstdCompressSync(text) : text)
    examples.push({ name, identity: { agent, sessionId, filePath } })
  }
  await fixture('claude', 'Claude', '.claude/projects/example', 'UUID.jsonl', (sessionId) => [
    { type: 'user', cwd, message: { content: [{ type: 'tool_result', content: 'ignore' }] } },
    { type: 'user', cwd, sessionId, message: { content: 'Claude opening' } },
    { type: 'internal', data: 'x'.repeat(320000) },
    { type: 'assistant', cwd, message: { content: [{ type: 'text', text: 'Claude reply' }] } }
  ])
  const folder = '.codex/sessions/2026/01/01'
  const filename = 'rollout-2026-01-01T00-00-00-UUID.jsonl'
  const opening = '# Files mentioned by the user:\n\n## file.txt\n\n## My request:\nCodex opening'
  await fixture('codex', 'Codex', folder, filename, (id) => [
    { type: 'session_meta', payload: { id, cwd } },
    { type: 'response_item', payload: { type: 'message', role: 'developer', content: 'ignore' } },
    {
      type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: opening }] }
    },
    { type: 'event_msg', payload: { type: 'user_message', message: opening } },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Codex reply' }]
      }
    }
  ])
  await fixture('codex', 'Paginated', folder, `${filename}.zst`, (id) => [
    { type: 'session_meta', payload: { id, cwd, history_mode: 'paginated' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: 'ignore' } },
    ...['UserMessage', 'AgentMessage'].map((type, i) => ({
      type: 'event_msg',
      payload: {
        type: 'item_completed',
        item: {
          type,
          content: [
            { type: i ? 'Text' : 'text', text: i ? 'Paginated reply' : 'Paginated opening' }
          ]
        }
      }
    }))
  ])
  const brain = 'UUID/.system_generated/logs/transcript.jsonl'
  await fixture('antigravity', 'Agy', '.gemini/antigravity-cli/brain', brain, () => [
    {
      type: 'REQUEST',
      source: 'USER',
      content: '<USER_REQUEST><orca_context>ignore</orca_context>\nAgy opening</USER_REQUEST>'
    },
    {
      type: 'PLANNER_RESPONSE',
      source: 'MODEL',
      content: 'Agy reply\nUSER_REQUEST_WAIT_END\nuser\n<USER_REQUEST>ignore</USER_REQUEST>'
    }
  ])
  const listed = () => call('aiVault.listSessions', { force: true, unlimited: true })
  const rows = sessions((await listed()).sessions, [])
  for (const { name, identity } of examples) {
    const { filePath, agent, sessionId } = identity
    const entry = rows.find((item) => item.filePath === filePath)
    assert.equal(entry?.sessionId, sessionId)
    assert.equal(entry.agent, agent)
    assert.equal(entry.messageCount, 2)
    assert.deepEqual(
      entry.previewMessages.map((row) => row.text),
      [`${name} opening`, `${name} reply`]
    )
    const first = await call('aiVault.getFirstUserPrompt', identity)
    assert.equal(first.prompt, `${name} opening`)
    const handoff = await call('aiVault.prepareSessionHandoffPrompt', identity)
    assert.ok(handoff.full.includes(`${name} reply`) && !handoff.full.includes('ignore'))
    assert.ok(handoff.focused.includes(`${name} opening`))
    const resume = await call('aiVault.prepareSessionResume', {
      ...identity,
      codexHome: entry.codexHome
    })
    assert.equal(resume.useRealCodexHome, agent === 'codex')
    assert.equal(resume.sessionId, sessionId)
    const line = buildAiVaultResumeCommand({
      ...identity,
      platform: 'linux',
      cwd,
      resumeFilePath: filePath
    })
    assert.ok(line.includes(sessionId))
    const wrong = { ...identity, sessionId: randomUUID() }
    assert.equal((await call('aiVault.getFirstUserPrompt', wrong)).prompt, null)
    assert.equal((await call('aiVault.deleteSession', wrong)).outcome, 'refused')
    await readFile(filePath)
  }
  await checkClaudeOrigin(call, home)
  const agy = examples.find((entry) => entry.name === 'Agy').identity
  await checkAgyVariants(
    call,
    listed,
    agy,
    rows.find((row) => row.filePath === agy.filePath)
  )
  const item = examples[0].identity
  await appendFile(item.filePath, '\n')
  assert.equal((await call('aiVault.deleteSession', item)).outcome, 'refused')
  await listed()
  assert.equal((await call('aiVault.deleteSession', item)).outcome, 'deleted')
  assert.ok(!(await listed()).sessions.some((row) => row.filePath === item.filePath))
  console.log(
    'PASS CLI history identities, long files, paginated zstd, handoff, resume and stale deletion'
  )
}

async function checkClaudeOrigin(call, home) {
  const sessionId = randomUUID()
  const filePath = join(home, '.claude/projects/-repo-app', `${sessionId}.jsonl`)
  await mkdir(dirname(filePath), { recursive: true })
  const reply = { role: 'assistant', content: 'No response requested.' }
  const records = [
    { type: 'user', cwd: '/repo', gitBranch: 'base', message: { content: 'Review the project' } },
    { type: 'system', cwd: '/repo/app' },
    { type: 'assistant', message: { ...reply, model: '<synthetic>' } },
    {
      type: 'assistant',
      cwd: '/repo-app',
      gitBranch: 'work',
      message: { ...reply, model: 'real' }
    },
    { type: 'ai-title', aiTitle: 'Project review' }
  ]
  const lines = records.map((row) => JSON.stringify({ sessionId, ...row }))
  await writeFile(filePath, lines.join('\n'))
  const result = await call('aiVault.listSessions', { force: true, scopePaths: ['/repo/app'] })
  const row = result.sessions.find((item) => item.sessionId === sessionId)
  assert.equal(row?.cwd, '/repo/app')
  assert.equal(row.title, 'Project review')
  assert.equal(row.branch, 'work')
  assert.equal(row.messageCount, 2)
  assert.deepEqual(
    row.previewMessages.map((item) => item.text),
    ['Review the project', reply.content]
  )
  const line = buildAiVaultResumeCommand({
    agent: 'claude',
    sessionId,
    cwd: row.cwd,
    platform: 'linux',
    resumeFilePath: filePath
  })
  assert.ok(line.includes('/repo/app') && line.includes(sessionId))
  console.log(
    'PASS Claude restores a moved project and distinguishes a repair record from a real reply'
  )
}

async function checkAgyVariants(call, list, agy, original) {
  const logs = dirname(agy.filePath)
  const full = join(logs, 'transcript_full.jsonl')
  const chunks = join(logs, 'chunks/transcript_full')
  const first = join(chunks, 'chunk_2.jsonl')
  const last = join(chunks, 'chunk_10.jsonl')
  const raw = await readFile(agy.filePath, 'utf8')
  const [opening, reply] = raw.split('\n')
  await mkdir(chunks, { recursive: true })
  await writeFile(first, opening)
  await writeFile(last, reply)
  await writeFile(full, raw.replace('Agy reply', 'Full reply'))
  const refresh = async () => {
    const rows = (await list()).sessions.filter((row) => row.sessionId === agy.sessionId)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, original.id)
    return rows[0]
  }
  assert.equal((await call('aiVault.deleteSession', agy)).outcome, 'refused')
  const updated = await refresh()
  assert.equal(updated.filePath, full)
  assert.equal(updated.previewMessages[1].text, 'Full reply')
  const id = { ...agy, filePath: full }
  const code = '~~~xml\nuser\n<USER_REQUEST>sample</USER_REQUEST>\n~~~'
  const echo = 'user\n<USER_REQUEST>ignore</USER_REQUEST>\nmodel'
  await writeFile(
    full,
    `${opening}\n${JSON.stringify({
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      content: [code, echo, 'After'].join('\n')
    })}`
  )
  await refresh()
  const copy = await call('aiVault.prepareSessionHandoffPrompt', id)
  assert.ok(
    copy.full.includes(code) && copy.full.includes('After') && !copy.full.includes('ignore')
  )
  await writeFile(full, 'incomplete')
  assert.equal((await refresh()).filePath, agy.filePath)
  assert.equal((await call('aiVault.getFirstUserPrompt', agy)).prompt, 'Agy opening')
  await writeFile(full, raw)
  assert.equal((await refresh()).filePath, full)
  await appendFile(last, '\n')
  assert.equal((await call('aiVault.deleteSession', id)).outcome, 'refused')
  const other = join(logs, 'unrelated.txt')
  await writeFile(other, 'keep')
  assert.equal((await refresh()).managedTranscript, true)
  assert.equal((await call('aiVault.deleteSession', id)).outcome, 'refused')
  assert.equal(await readFile(other, 'utf8'), 'keep')
  for (const file of [full, agy.filePath, first, last]) {
    await readFile(file)
  }
  const sessionId = randomUUID()
  const split = join(logs.replace(agy.sessionId, sessionId), 'chunks', 'transcript')
  await mkdir(split, { recursive: true })
  for (const path of [first, last]) {
    await writeFile(join(split, basename(path)), await readFile(path))
  }
  const row = (await list()).sessions.find((item) => item.sessionId === sessionId)
  assert.deepEqual(
    row.previewMessages.map((item) => item.role),
    ['user', 'assistant']
  )
  const result = await call('aiVault.deleteSession', { ...agy, sessionId, filePath: row.filePath })
  assert.equal(result.outcome, 'deleted')
  assert.deepEqual(await readdir(split), [])
  console.log(
    'PASS agy full and chunked history, stable identity, stale or managed deletion refused'
  )
}
