import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { terminalProfile } from './live-terminal.mjs'
import { cleanupFixture } from './live-cleanup.mjs'
import { hubFixture, hubFiles } from './live-project.mjs'
import { temporaryRuntime, testEnvironment } from './live-daemon.mjs'
import { serveWorkspacePage } from './live-ports.mjs'
import { chatFixture, mailFixture } from './live-chat.mjs'
import { hibernationFixture } from './live-hibernation.mjs'
import { clients, localInference } from './live-inference.mjs'
import { vaultFixture } from './live-vault.mjs'
import { folderFixture } from './live-folders.mjs'
import { rosterFixture } from './live-roster.mjs'
import {
  companionFixture,
  phoneChecks,
  phoneModelChecks,
  verifyMobileLinks
} from './live-companion.mjs'
import { stagePhone } from './stage-phone.mjs'
import { phoneFixture } from './live-phone.mjs'
import { skillsFixture } from './live-skills.mjs'
import { sourceFixture, gitSettingsFixture } from './live-source.mjs'
import { connectDesktop } from './live-session.mjs'

const root = join(import.meta.dirname, '../..')
const output = join(root, 'out/nsh-linux')
await mkdir(output, { recursive: true })

async function fixture(home, client, file) {
  const path = join(home, 'Sunshine')
  await mkdir(join(path, 'src'), { recursive: true })
  await writeFile(join(path, 'README.md'), '# Sunshine\nRead me\n')
  await writeFile(join(path, 'nsh.json'), '{}')
  if (file.endsWith('/keyboard.test.tsx')) {
    await writeFile(join(path, '.example'), 'dotfile')
  }
  await writeFile(join(path, 'src/main.ts'), 'export const answer = 42\n')
  await writeFile(join(path, 'data.csv'), 'id,name\n1,"red, green"\n2,"quoted ""word"""\n')
  await writeFile(join(path, 'opaque.bin'), new Uint8Array([0, 0, 0, 0xff, 0x80]))
  await copyFile(join(root, 'v2/brand/favicon.png'), join(path, 'sun.png'))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: path,
      env: testEnvironment(home)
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
  if (file.endsWith('/terminal-profile.test.tsx')) {
    return terminalProfile(client, path)
  }
  if (file.endsWith('/manual-cleanup.test.tsx')) {
    return cleanupFixture(home, client, path, git)
  }
  if (hubFiles.includes(file)) {
    return hubFixture(home, client, file, path, git)
  }
  if (file.endsWith('/hibernation.test.tsx')) {
    return hibernationFixture(client, path)
  }
  if (file.endsWith('/git-settings.test.tsx')) {
    return gitSettingsFixture(path, client, git)
  }
  if (file.startsWith('v2/tests/phone/')) {
    return companionFixture(home, client, file, path)
  }
  if (file.endsWith('/mobile.test.tsx')) {
    return phoneFixture(home, client, path)
  }
  if (file.endsWith('/skills.test.tsx')) {
    return skillsFixture(home)
  }
  if (file.endsWith('/orchestration.test.tsx')) {
    return rosterFixture(home, client, path)
  }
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
  if (file.endsWith('/chat-stop.test.tsx')) {
    await client.call('settings.update', { nativeChatQueueFollowUps: true })
  }
  if (file.endsWith('/chat-stop.test.tsx') || file.endsWith('/chat-history.test.tsx')) {
    return chatFixture(home, client, 'codex')
  }
  return source
}

async function verify(file, withProject = false, agent) {
  const companion = file.startsWith('v2/tests/phone/')
  const model = agent && localInference(agent)
  const worker = file.endsWith('/phone/worker.test.tsx')
  if (model && worker) {
    model.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = '512'
  }
  if (model && file.endsWith('/phone/question.test.tsx')) {
    model.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = '432'
  }
  const host = await temporaryRuntime(
    companion,
    model?.env,
    file.endsWith('/project-vault.test.tsx') ? join(root, 'out') : undefined
  )
  const { home } = host
  let client
  let source
  let listener
  try {
    if (withProject) {
      if (file.endsWith('/projects.test.tsx')) {
        await writeFile(
          join(home, '.gitconfig'),
          '[user]\nname = Sunshine\nemail = test@example.invalid\n'
        )
      }
      await model?.setup(home)
      const { url, headers } = await host.start()
      client = await connectDesktop(url, headers)
      if (agent === 'codex' && process.argv.includes('--shared-codex')) {
        await client.call('settings.update', { desktopExperiments: { sharedCodex: true } })
        assert.equal(
          (await client.call('settings.get')).settings.desktopExperiments.sharedCodex,
          true
        )
      }
      await model?.check(client)
      source = await fixture(home, client, file)
      if (file.endsWith('/ports.test.tsx')) {
        listener = await serveWorkspacePage(home, client)
      }
    }
    const child = spawn(
      'xvfb-run',
      [
        '-a',
        '-s',
        '-screen 0 1600x1000x24 -noreset',
        'nsh',
        'test',
        '--target',
        'linux',
        ...(model && file.endsWith('/chat-inference.test.tsx') ? ['--filter', agent] : []),
        join(root, file)
      ],
      {
        cwd: home,
        env: {
          ...testEnvironment(home),
          GDK_BACKEND: 'x11',
          SUNSHINE_USER_DATA: host.profile,
          ORCA_USER_DATA: host.profile,
          PATH: `${root}/cpp/build:${root}/v2/bin:${process.env.PATH}`
        },
        stdio: 'inherit',
        timeout: worker ? 1480000 : model ? 930000 : companion ? 138000 : 90000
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
    await source?.during?.(child)
    const [code] = await exit
    for (const name of await readdir(home)) {
      if (name.endsWith('.png') && !name.startsWith('qr-private')) {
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
    if (!companion && !file.endsWith('/hibernation.test.tsx')) {
      await model?.verify(client)
    }
    await listener?.verify()
    if (file.endsWith('/preferences.test.tsx')) {
      assert.equal((await client.call('settings.get')).settings.nestWorkspaces, false)
      assert.equal((await client.call('cli.getInstallStatus')).state, 'not_installed')
      assert.equal(await readFile(markdown, 'utf8'), '# Sunshine\nRead mex\n')
      console.log('PASS host preference, CLI install/removal and auto-save')
    }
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
if (process.argv.includes('--phone-agent')) {
  await stagePhone()
  const check = process.argv[process.argv.indexOf('--phone-agent') + 1]
  assert.ok(
    Object.hasOwn(phoneModelChecks, check),
    'Expected codex, claude, handoff, question or worker'
  )
  const { agent, file } = phoneModelChecks[check]
  await verify(`v2/tests/phone/${file}.test.tsx`, true, agent)
} else if (process.argv.includes('--phone')) {
  await stagePhone()
  const selected = process.argv[process.argv.indexOf('--phone') + 1]
  assert.ok(!selected || [...phoneChecks, 'links'].includes(selected), 'Unknown phone test')
  if (!selected || selected === 'links') {
    await verifyMobileLinks()
  }
  for (const check of phoneChecks) {
    if (!selected || selected === check) {
      await verify(`v2/tests/phone/${check}.test.tsx`, true)
    }
  }
} else if (process.argv.includes('--project-settings')) {
  for (const file of hubFiles) {
    await verify(file, true)
  }
} else if (process.argv.includes('--hibernate')) {
  await verify('v2/tests/hibernation.test.tsx', true, 'codex')
} else if (process.argv.includes('--shared-codex')) {
  await verify('v2/tests/chat-inference.test.tsx', true, 'codex')
} else if (process.argv.includes('--local-model')) {
  const selected = process.argv[process.argv.indexOf('--local-model') + 1]
  for (const agent of selected ? [selected] : clients) {
    await verify('v2/tests/chat-inference.test.tsx', true, agent)
  }
} else if (process.argv.includes('--chat')) {
  await verify('v2/tests/chat.test.tsx', true)
  await verify('v2/tests/chat-stop.test.tsx', true)
  await verify('v2/tests/chat-history.test.tsx', true)
  await verify('v2/tests/chat-mail.test.tsx', true)
} else if (process.argv.includes('--mobile')) {
  await verify('v2/tests/mobile.test.tsx', true)
} else if (process.argv.includes('--vault')) {
  await verify('v2/tests/vault.test.tsx', true)
} else {
  await verify('v2/desktop/App.test.tsx')
  await verify('v2/tests/workbench.test.tsx', true)
  await verify('v2/tests/languages.test.tsx')
  await verify('v2/tests/preferences.test.tsx', true)
  await verify('v2/tests/keyboard.test.tsx', true)
  await verify('v2/tests/manual-cleanup.test.tsx', true)
  await verify('v2/tests/orchestration.test.tsx', true)
  await verify('v2/tests/skills.test.tsx', true)
  await verify('v2/tests/console.test.tsx', true)
  await verify('v2/tests/sessions.test.tsx', true)
  await verify('v2/tests/terminal-profile.test.tsx', true)
  await verify('v2/tests/ports.test.tsx', true)
  await verify('v2/tests/checks.test.tsx')
  await verify('v2/tests/projects.test.tsx', true)
  await verify('v2/tests/folders.test.tsx', true)
  await verify('v2/tests/documents.test.tsx', true)
  await verify('v2/tests/explorer.test.tsx', true)
  await verify('v2/tests/git-settings.test.tsx', true)
  await verify('v2/tests/source.test.tsx', true)
  await verify('v2/tests/conflict.test.tsx', true)
  await verify('v2/tests/discard.test.tsx', true)
  await verify('v2/tests/binary-conflict.test.tsx', true)
}
