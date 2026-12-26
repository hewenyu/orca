import assert from 'node:assert/strict'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { startHost } from './chat-fixture.mjs'
import { temporaryRuntime, testEnvironment } from './live-daemon.mjs'

const commands = { claude: 'claude', codex: 'codex', antigravity: 'agy' }

const login = `#!/bin/sh
test "$1" = -ilc && test "$PWD" -ef "$HOME" || exit 2
echo 'login banner = ready'
echo captured >> "$HOME/captures"
export SUN_SELECTED=selected SUN_REMAINING=remaining LANG=C
export PATH=".:relative:$HOME/profile tools:/usr/bin:/bin"
exec /bin/sh -c "$2"
`

async function checkDiscovery(useProfile) {
  const env = {
    ...testEnvironment(),
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    CODEX_THREAD_ID: 'parent',
    CLAUDECODE: 'parent'
  }
  const host = await temporaryRuntime(false, env)
  let app
  try {
    env.SHELL = join(host.home, 'bash')
    await writeFile(env.SHELL, login, { mode: 0o700 })
    const tools = join(host.home, useProfile ? 'profile tools' : '.local/bin')
    await mkdir(tools, { recursive: true })
    await symlink(process.execPath, join(tools, 'sunshine-test-runtime'))
    for (const command of Object.values(commands)) {
      await symlink(
        resolve(import.meta.dirname, '../tests/harnesses', command),
        join(host.home, `test-${command}`)
      )
      await writeFile(
        join(tools, command),
        `#!/bin/sh
test -z "$CODEX_THREAD_ID$CLAUDECODE$ORCA_SHELL_PATH_PROBE" || exit 2
test "$LANG" = C && test "$SUN_SELECTED" = selected || exit 3
case ":$PATH:" in *:.:*|*:relative:*) exit 4;; esac
echo "${command} $SUN_REMAINING" >> "$HOME/launches"
exec sunshine-test-runtime "$HOME/test-${command}" "$@"
`,
        { mode: 0o700 }
      )
    }
    app = await startHost(host)
    const [paths, installed] = await Promise.all([
      app.call('cli.localAgentPaths'),
      app.call('agent.installed')
    ])
    assert.equal(await readFile(join(host.home, 'captures'), 'utf8'), 'captured\n')
    assert.equal(installed.agents.length, 3)
    for (const { agent, executable } of installed.agents) {
      assert.equal(executable, join(tools, commands[agent]))
      assert.equal(paths[agent].executablePath, executable)
    }
    for (const enabled of [false, true]) {
      const log = join(host.home, 'launches')
      await writeFile(log, '')
      const { settings } = await app.call('settings.update', {
        nativeChatInheritShellEnvironment: enabled,
        nativeChatShellEnvironmentVariables: [
          'SUN_SELECTED',
          'SUN_REMAINING invalid',
          'SUN_SELECTED',
          42
        ]
      })
      assert.deepEqual(settings.nativeChatShellEnvironmentVariables, ['SUN_SELECTED'])
      for (const agent of Object.keys(commands)) {
        const catalog = await app.call('agentSession.modelCatalog', {
          agent,
          worktree: app.worktree,
          waitForListing: true
        })
        assert.ok(catalog.models?.length, agent)
        const chat = await app.create(agent)
        await chat.done(await chat.send('check environment'))
        await chat.stop()
      }
      const entries = (await readFile(log, 'utf8')).split('\n').filter(Boolean)
      for (const command of Object.values(commands)) {
        const launches = entries.filter((s) => s.startsWith(`${command} `))
        assert.ok(launches.length >= 2, `catalog and chat launch ${command}`)
        assert.ok(launches.every((s) => s === `${command} ${enabled ? 'remaining' : ''}`))
      }
    }
  } finally {
    app?.close()
    await host.cleanup()
  }
}

export async function verifyChatEnvironment() {
  await checkDiscovery(true)
  await checkDiscovery(false)
  console.log(
    'PASS login shell and fallback PATH, selected variables, parent stamps and model catalog refresh'
  )
}
