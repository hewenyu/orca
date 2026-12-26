import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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
      type: 'USER_INPUT',
      source: 'USER_EXPLICIT',
      content: '<USER_REQUEST><orca_context>ignore</orca_context>\nAgy opening</USER_REQUEST>'
    },
    { type: 'PLANNER_RESPONSE', source: 'MODEL', content: 'Agy reply' }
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
