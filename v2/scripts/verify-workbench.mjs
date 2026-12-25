import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { temporaryRuntime } from './live-daemon.mjs'
import { serveWorkspacePage } from './live-ports.mjs'
import { chatEnvironment, chatFixture, mailFixture } from './live-chat.mjs'
import { vaultFixture } from './live-vault.mjs'
import { folderFixture } from './live-folders.mjs'
import { sourceFixture } from './live-source.mjs'
import { connectDesktop } from './live-session.mjs'

const root = join(import.meta.dirname, '../..')
const output = join(root, 'out/nsh-linux')
await mkdir(output, { recursive: true })

async function fixture(home, client, file) {
  const path = join(home, 'Sunshine')
  await mkdir(join(path, 'src'), { recursive: true })
  await writeFile(join(path, 'README.md'), '# Sunshine\nRead me\n')
  await writeFile(join(path, 'nsh.json'), '{}')
  await writeFile(join(path, 'src/main.ts'), 'export const answer = 42\n')
  await writeFile(join(path, 'data.csv'), 'id,name\n1,"red, green"\n2,"quoted ""word"""\n')
  await writeFile(join(path, 'opaque.bin'), new Uint8Array([0, 0, 0, 0xff, 0x80]))
  await copyFile(join(root, 'mobile/assets/favicon.png'), join(path, 'sun.png'))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: path,
      env: { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
    })
  git('init', '-qb', 'main')
  git('add', '.')
  git(
    '-c',
    'user.name=Sunshine',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'Initial'
  )
  git('branch', 'maintenance')
  const source = await sourceFixture(home, file, git)
  await client.call('repo.add', { path })
  if (file.endsWith('/vault.test.tsx')) {
    return vaultFixture(home, client, path)
  }
  if (file.endsWith('/folders.test.tsx')) {
    return folderFixture(home, client, git)
  }
  if (file.endsWith('/chat-mail.test.tsx')) {
    return mailFixture(home, client)
  }
  if (file.endsWith('/chat.test.tsx')) {
    return chatFixture(home, client, 'claude')
  }
  if (file.endsWith('/chat-stop.test.tsx') || file.endsWith('/chat-history.test.tsx')) {
    return chatFixture(home, client, 'codex')
  }
  return source
}

async function verify(file, withProject = false) {
  const environment = process.argv.includes('--chat') ? chatEnvironment() : process.env
  const host = await temporaryRuntime(false, environment)
  const { home } = host
  let client
  let source
  let listener
  try {
    if (withProject) {
      const { url, headers } = await host.start()
      client = await connectDesktop(url, headers)
      source = await fixture(home, client, file)
      if (file.endsWith('/ports.test.tsx')) {
        listener = await serveWorkspacePage(home, client)
      }
    }
    const child = spawn(
      'xvfb-run',
      ['-a', '-s', '-screen 0 1600x1000x24', 'nsh', 'test', '--target', 'linux', join(root, file)],
      {
        cwd: home,
        env: {
          ...environment,
          HOME: home,
          USERPROFILE: home,
          XDG_CONFIG_HOME: home,
          XDG_DATA_HOME: home,
          XDG_CACHE_HOME: home,
          ORCA_BACKGROUND_LAUNCH: '1',
          ORCA_USER_DATA: host.profile,
          PATH: `${root}/v2/bin:${process.env.PATH}`
        },
        stdio: 'inherit',
        timeout: 90000
      }
    )
    const exit = once(child, 'exit')
    const markdown = join(home, 'Sunshine/README.md')
    const external = '# Other author\nNew text\n'
    const documents = file.endsWith('/documents.test.tsx')
    const observed = []
    if (documents) {
      for (const name of ['editor-dirty', 'editor-kept']) {
        while (
          child.exitCode === null &&
          child.signalCode === null &&
          !existsSync(join(home, `${name}.png`))
        ) {
          await delay(50)
        }
        if (child.exitCode !== null || child.signalCode !== null) {
          break
        }
        observed.push(await readFile(markdown, 'utf8'))
        await writeFile(markdown, external)
      }
    }
    await source?.during(child)
    const [code] = await exit
    for (const name of await readdir(home)) {
      if (name.endsWith('.png')) {
        await copyFile(join(home, name), join(output, name))
      }
    }
    assert.equal(code, 0, `NSH failed in ${file}`)
    if (documents) {
      assert.deepEqual(observed, ['# Sunshine\nRead mex\n', '# Sunny\nRead mex\n'])
      assert.equal(await readFile(markdown, 'utf8'), external)
      console.log('PASS GTK saved the expected content and preserved external edits')
    }
    await source?.verify()
    await listener?.verify()
    if (file.endsWith('/console.test.tsx')) {
      assert.deepEqual(
        (await client.call('settings.getTerminalQuickCommands')).terminalQuickCommands,
        []
      )
      console.log('PASS persisted quick command removal')
    }
    if (client) {
      assert.ok((await client.call('status.get')).pid)
      console.log('PASS the desktop leaves the shared daemon running')
    }
  } finally {
    await listener?.cleanup()
    client?.close()
    await host.cleanup()
  }
}
if (process.argv.includes('--chat')) {
  await verify('v2/tests/chat.test.tsx', true)
  await verify('v2/tests/chat-stop.test.tsx', true)
  await verify('v2/tests/chat-history.test.tsx', true)
  await verify('v2/tests/chat-mail.test.tsx', true)
} else if (process.argv.includes('--vault')) {
  await verify('v2/tests/vault.test.tsx', true)
} else {
  await verify('v2/desktop/App.test.tsx')
  await verify('v2/tests/workbench.test.tsx', true)
  await verify('v2/tests/console.test.tsx', true)
  await verify('v2/tests/ports.test.tsx', true)
  await verify('v2/tests/checks.test.tsx')
  await verify('v2/tests/projects.test.tsx', true)
  await verify('v2/tests/folders.test.tsx', true)
  await verify('v2/tests/documents.test.tsx', true)
  await verify('v2/tests/explorer.test.tsx', true)
  await verify('v2/tests/source.test.tsx', true)
  await verify('v2/tests/conflict.test.tsx', true)
  await verify('v2/tests/discard.test.tsx', true)
  await verify('v2/tests/binary-conflict.test.tsx', true)
}
