import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { temporaryRuntime, testEnvironment } from './live-daemon.mjs'
import { connectDesktop } from './live-session.mjs'

export const phoneChecks = ['probe', 'languages', 'lock', 'terminal', 'review', 'exchange']
export const phoneModelChecks = {
  codex: { agent: 'codex', file: 'chat' },
  handoff: { agent: 'codex', file: 'handoff' },
  claude: { agent: 'claude', file: 'deny' },
  question: { agent: 'claude', file: 'question' },
  worker: { agent: 'claude', file: 'worker' }
}

export async function companionFixture(home, client, file, path) {
  await writeFile(join(path, 'src/main.ts'), 'export const answer = 90\n')
  if (file.endsWith('/worker.test.tsx')) {
    return workerFixture(home, client, path)
  }
  if (file.endsWith('/review.test.tsx')) {
    return reviewFixture(home, client, path)
  }
  return {
    async verify() {
      if (file.endsWith('/terminal.test.tsx')) {
        assert.equal(
          (await readFile(join(path, 'phone-check.txt'), 'utf8')).trim(),
          '手机端 已连接'
        )
      }
      const deny = file.endsWith('/deny.test.tsx')
      const question = file.endsWith('/question.test.tsx')
      const handoff = file.endsWith('/handoff.test.tsx')
      if (!deny && !question && !handoff && !file.endsWith('/chat.test.tsx')) {
        return
      }
      const { snapshots } = await client.call('session.tabs.listAll')
      const sessions = snapshots.flatMap((row) =>
        row.tabs.filter((tab) => tab.type === 'agent-session')
      )
      assert.equal(sessions.length, 1)
      const { page } = await client.call('agentSession.history', {
        sessionId: sessions[0].sessionId,
        direction: 'tail',
        limit: 40
      })
      const rows = page.items.map((item) => item.body)
      assert.equal(rows.filter((r) => r.role === 'user').length, 1)
      if (handoff) {
        const user = rows.find((row) => row.role === 'user')
        const text = user.blocks
          .filter((block) => block.type === 'text')
          .map((block) => block.text)
          .join('')
        assert.equal(
          text,
          'src/main.ts:1\nRespond only with SUN_READY. Do not read any files, use tools, or run commands.'
        )
        console.log(
          'PASS the saved phone comment reached the selected agent with its path and line'
        )
      }
      if (question) {
        const prompts = rows.filter((row) => row.kind === 'question')
        let count = 0
        for (const row of prompts) {
          assert.equal(row.resolution.state, 'resolved')
          const expected = row.questions.map((tree) => {
            assert.equal(tree.multiSelect, true)
            const second = count++ % 2 ? 2 : 1
            return {
              questionId: tree.id,
              optionIds: [tree.options[0].id, tree.options[second].id]
            }
          })
          assert.deepEqual(row.resolution.answers, expected)
        }
        assert.ok(count >= 2, 'Expected at least two multiple choice questions')
        console.log(
          'PASS desktop history matched the individual selections on',
          prompts.length,
          'requests'
        )
      } else if (deny) {
        assert.ok(
          rows.some((row) => row.kind === 'approval' && row.resolution.state === 'resolved')
        )
        assert.ok(!existsSync(join(home, 'note.txt')) && !existsSync(join(path, 'note.txt')))
        console.log('PASS denied write recorded without creating a file')
      } else {
        const turns = rows.filter((r) => r.kind === 'turn')
        assert.equal(turns.length, 1)
        assert.equal(turns[0].outcome, 'success')
        assert.ok(
          rows.some(
            (row) =>
              row.role === 'assistant' &&
              row.blocks.some((b) => b.type === 'text' && b.text.includes('SUN_READY'))
          )
        )
        console.log('PASS desktop history shows a single successful round trip to the local CLI')
      }
    }
  }
}

export async function verifyMobileLinks() {
  const app = join(import.meta.dirname, '../mobile')
  const temp = await mkdtemp(join(app, '.nsh', 'links-'))
  const hosts = []
  const clients = []
  async function host(name) {
    const daemon = await temporaryRuntime(true)
    hosts.push(daemon)
    const { url, headers } = await daemon.start()
    const client = await connectDesktop(url, headers)
    clients.push(client)
    await client.call('settings.update', { machineName: name })
    const { interfaces } = await client.call('pairing.listNetworkInterfaces')
    const address = interfaces.find((i) => i.hasDefaultRoute)?.address ?? interfaces[0]?.address
    assert.ok(address, 'A direct LAN interface is required')
    const offer = await client.call('pairing.createOffer', { scope: 'mobile', address })
    assert.ok(offer.available)
    return { client, home: daemon.home, offer }
  }
  try {
    const one = await host('Sunshine One')
    const two = await host('Sunshine Two')
    const repo = join(one.home, 'Review')
    const git = (...args) =>
      execFileSync('git', args, { cwd: repo, env: testEnvironment(one.home) })
    execFileSync('git', ['init', '-qb', 'phone', repo], { env: testEnvironment(one.home) })
    const path = join(repo, 'sample.txt')
    await writeFile(path, 'Version 1\n')
    git('add', 'sample.txt')
    git(
      '-c',
      'user.name=Sunshine',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'First version'
    )
    await writeFile(path, 'Version 2\n')
    await one.client.call('repo.add', { path: repo })
    // NSH confines assets to the app root. Keep temporary tickets in its ignored
    // build directory. The test driver never puts them on the command line.
    const fixture = join(temp, 'Links.test.tsx')
    await writeFile(
      fixture,
      `import {open,test} from 'nsh/test'
import {verifyLinks} from '../../../tests/phone/links'
test('scan, open another host by link, suspend, resume and revoke',async()=>{
 const first=${JSON.stringify(one.offer.pairingUrl)}
 const second=${JSON.stringify(two.offer.pairingUrl)}
 const app=await open('../../App.tsx',{platform:'android',network:'live',host:{handlers:{scanPairingCode:()=>first}},width:393,height:852})
 await verifyLinks(app,first,second)
},104000)
`,
      { mode: 0o600 }
    )
    const child = spawn('nsh', ['test', fixture], {
      env: testEnvironment(one.home),
      cwd: app,
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    const revocations = []
    function handle(bytes) {
      output += bytes.toString()
      if (output.includes('REVOKE_FIRST') && revocations.length === 0) {
        revocations.push(
          one.client
            .call('pairing.revokeDevice', { deviceId: one.offer.deviceId })
            .catch(() => null)
        )
      }
    }
    child.stdout.on('data', handle)
    child.stderr.on('data', handle)
    const [status] = await once(child, 'close')
    console.log(
      output.replaceAll(/(orca:\/\/\S+|[a-zA-Z0-9+/_=-]{32,})/g, '[hidden]').slice(0, 750)
    )
    assert.equal(status, 0)
    const [revoke] = await Promise.all(revocations)
    assert.equal(revoke?.status, 'revoked')
  } finally {
    await rm(temp, { force: true, recursive: true })
    for (const client of clients) {
      client.close()
    }
    for (const daemon of hosts) {
      await daemon.cleanup()
    }
  }
}

async function workerFixture(home, client, path) {
  await client.call('settings.update', { agentDefaultSurface: 'chat' })
  assert.equal((await client.call('cli.install')).state, 'installed')
  const hook = join(home, 'leader-hook.mjs')
  await copyFile(join(import.meta.dirname, '../tests/phone/worker-hook.mjs'), hook)
  await mkdir(join(home, '.claude'), { recursive: true })
  const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`
  const command = [process.execPath, hook].map(quote).join(' ')
  const file = join(home, '.claude/settings.json')
  const settings = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : {}
  settings.hooks ??= {}
  settings.hooks.UserPromptSubmit ??= []
  settings.hooks.UserPromptSubmit.push({ hooks: [{ type: 'command', command, timeout: 95 }] })
  await writeFile(file, JSON.stringify(settings), { mode: 0o600 })
  return {
    async verify() {
      assert.ok(existsSync(join(home, 'worker-started')))
      const { snapshots } = await client.call('session.tabs.listAll')
      const sessions = snapshots.flatMap((row) =>
        row.tabs.filter((tab) => tab.type === 'agent-session' && tab.agent === 'claude')
      )
      assert.equal(sessions.length, 2)
      const answers = []
      for (const { sessionId } of sessions) {
        const { page } = await client.call('agentSession.history', {
          sessionId,
          direction: 'tail',
          limit: 40
        })
        for (const { body } of page.items) {
          if (body.kind === 'approval') {
            answers.push([body.resolution.state, body.resolution.selectedOptionId])
          }
        }
      }
      assert.deepEqual(answers, [['resolved', 'deny']])
      for (const folder of [home, path]) {
        assert.ok(!existsSync(join(folder, 'worker-note.txt')))
      }
      console.log('PASS a denial from the leader phone reached the worker and prevented the write')
    }
  }
}

async function reviewFixture(home, client, path) {
  const { worktrees } = await client.call('worktree.list')
  const tree = worktrees.find((item) => item.path === path)
  assert.ok(tree)
  const worktree = `id:${tree.id}`
  const read = async () => (await client.call('worktree.show', { worktree })).worktree
  return {
    async during(child) {
      async function ready(file) {
        while (child.exitCode === null && child.signalCode === null) {
          if (existsSync(join(home, `phone-${file}.png`))) {
            return true
          }
          await delay(50)
        }
        return false
      }
      if (!(await ready('before-file-change'))) {
        return
      }
      await writeFile(
        join(path, 'src/main.ts'),
        '// Another developer\nexport const answer = 100\n'
      )
      if (!(await ready('before-comment-change'))) {
        return
      }
      const { diffComments } = await read()
      assert.deepEqual(
        diffComments.map((n) => [n.lineNumber, n.body]),
        [[2, '保留示例回答 42']]
      )
      console.log('PASS one comment on the reselected line after an external edit')
      const next = { ...diffComments[0], body: 'Updated on the desktop', updatedAt: Date.now() }
      await client.call('worktree.set', {
        worktree,
        diffCommentsBase: diffComments,
        diffComments: [next]
      })
      const guarded = await client.call('worktree.set', {
        worktree,
        mobileDiffReviewInstanceId: tree.instanceId ?? null,
        removeDiffCommentIfUnchanged: diffComments[0]
      })
      assert.equal(guarded.worktree.diffComments[0].body, next.body)
      console.log('PASS the host refused to delete a newer revision')
    },
    async verify() {
      assert.deepEqual((await read()).diffComments, [])
      console.log('PASS the updated comment was removed only after fresh confirmation')
    }
  }
}
