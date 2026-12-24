import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { temporaryRuntime } from './live-daemon.mjs'
import { connectDesktop } from './live-session.mjs'

const root = join(import.meta.dirname, '../..')
const output = join(root, 'out/nsh-linux')
await mkdir(output, { recursive: true })

async function fixture(home, client) {
  const path = join(home, 'Sunshine')
  await mkdir(join(path, 'src'), { recursive: true })
  await writeFile(join(path, 'README.md'), '# Sunshine\nRead me\n')
  await writeFile(join(path, 'nsh.json'), '{}')
  await writeFile(join(path, 'src/main.ts'), 'export const answer = 42\n')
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
  await client.call('repo.add', { path })
}

async function verify(file, withProject = false) {
  const host = await temporaryRuntime()
  const { home } = host
  let client
  try {
    if (withProject) {
      const { url, headers } = await host.start()
      client = await connectDesktop(url, headers)
      await fixture(home, client)
    }
    const child = spawn(
      'xvfb-run',
      ['-a', '-s', '-screen 0 1600x1000x24', 'nsh', 'test', '--target', 'linux', join(root, file)],
      {
        cwd: home,
        env: {
          ...process.env,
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
    const [code] = await once(child, 'exit')
    for (const name of await readdir(home)) {
      if (name.endsWith('.png')) {
        await copyFile(join(home, name), join(output, name))
      }
    }
    assert.equal(code, 0, `NSH failed in ${file}`)
    if (client) {
      assert.ok((await client.call('status.get')).pid)
      console.log('PASS the desktop leaves the shared daemon running')
    }
  } finally {
    client?.close()
    await host.cleanup()
  }
}
await verify('v2/desktop/App.test.tsx')
await verify('v2/tests/workbench.test.tsx', true)
await verify('v2/tests/projects.test.tsx', true)
