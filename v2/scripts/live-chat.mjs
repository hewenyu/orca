import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { formatOrcaSessionAddress } from '../../src/shared/agent-session/identity/orca-session-address.ts'
import { glob, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Exercise signed-out CLI starts in a throwaway home. Do not pass the caller's
// provider env, auth helpers, SSH agent, shell startup or D-Bus session.
export function chatEnvironment() {
  const keep = [
    'PATH',
    'LD_LIBRARY_PATH',
    'XDG_DATA_DIRS',
    'NSH_TSC',
    'LANG',
    'LC_ALL',
    'GSETTINGS_SCHEMA_DIR',
    'CI'
  ]
  return {
    ...Object.fromEntries(keep.map((key) => [key, process.env[key]])),
    ORCA_BACKGROUND_LAUNCH: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  }
}

export async function chatFixture(home, client, agent) {
  const cli = await client.call('cli.localAgentPaths')
  assert.equal(cli[agent]?.state, 'found', `Install ${agent} on PATH to run this test`)
  if (agent === 'codex') {
    return
  }
  const body = Buffer.alloc(400109)
  for (let index = 0; index < body.length; index++) {
    body[index] = (index * 13) % 251
  }
  await writeFile(join(home, 'review note.bin'), body)
  await writeFile(join(home, 'empty.txt'), '')
  const icon = await readFile(join(home, 'Sunshine/sun.png'))
  return {
    async during() {},
    async verify() {
      const files = await Array.fromAsync(
        glob(join(home, '.sunshine-v2/agent-session-attachments/*/*'))
      )
      const bytes = await Promise.all(files.map((file) => readFile(file)))
      assert.ok(
        bytes.some((value) => value.equals(body)),
        'Multi-chunk file differs from source'
      )
      assert.ok(
        bytes.some((value) => !value.length),
        'Missing empty upload'
      )
      assert.ok(
        bytes.some((value) => value.equals(icon)),
        'Image differs from source'
      )
      console.log('PASS verified multi-chunk and empty file and PNG upload contents')
    }
  }
}

export async function mailFixture(home, client) {
  await chatFixture(home, client, 'codex')
  let sessionId, handle
  return {
    async during(child) {
      while (
        child.exitCode === null &&
        child.signalCode === null &&
        !existsSync(join(home, 'chat-codex-inbox.png'))
      ) {
        await delay(50)
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        return
      }
      const tree = (await client.call('worktree.list')).worktrees.find(
        (row) => row.path === join(home, 'Sunshine')
      )
      const current = (await client.call('session.tabs.listAll')).snapshots.find(
        (snapshot) => snapshot.worktree === tree.id
      )
      const chat = current.tabs.find((tab) => tab.type === 'agent-session' && tab.agent === 'codex')
      sessionId = chat.sessionId
      const { terminals } = await client.call('terminal.list', { worktree: `id:${tree.id}` })
      assert.equal(terminals.length, 1)
      handle = terminals[0].handle
      await client.call('orchestration.send', {
        from: handle,
        to: formatOrcaSessionAddress(sessionId),
        subject: 'Review complete',
        body: 'Reply only SUN_READY. Do not read files or call tools. This is an isolated Linux test.'
      })
    },
    async verify() {
      const { page } = await client.call('agentSession.history', {
        sessionId,
        direction: 'tail',
        limit: 40
      })
      const delivered = page.items.filter(
        (row) => row.body.from?.orchestration?.message === 'mail-notice'
      )
      assert.equal(delivered.length, 1)
      assert.equal(delivered[0].body.from.senders[0].party.terminalHandle, handle)
      console.log('PASS one host mail from the original terminal reached the chat')
    }
  }
}
