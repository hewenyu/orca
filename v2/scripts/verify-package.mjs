import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readlink, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { temporaryRuntime, testEnvironment } from './live-daemon.mjs'
import { connectDesktop } from './live-session.mjs'
import { terminalMultiplex } from '../desktop/terminal.ts'
import { TerminalStreamOpcode as Op } from '../shared/terminal/stream/terminal-stream-protocol.ts'

const root = join(import.meta.dirname, '../..')
const { name, id, version } = JSON.parse(await readFile(join(root, 'v2/desktop/nsh.json'), 'utf8'))
const output = join(root, 'out/nsh-linux/packaged.png')
const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
const archive = resolve(
  process.argv[2] ?? join(root, `out/nsh-dist/${name}-${version}-linux-${arch}.tar.gz`)
)

async function exercise(client, home, until) {
  const terminals = async () =>
    (await client.call('terminal.list', { includePreview: false })).terminals
  await until(async () => (await terminals()).length > 0, 'workbench auto-opened a PTY')
  const projects = join(home, 'sunshine', 'projects')
  assert.equal((await client.call('repo.defaultCreateParent')).parentPath, projects)
  const initial = await client.call('worktree.list')
  assert.ok(initial.worktrees.some((tree) => tree.path === join(projects, 'Home')))
  console.log('PASS packaged Home and project creation share the Sunshine projects directory')
  const project = join(home, 'Sunshine package')
  await mkdir(project)
  const git = (...args) => execFileSync('git', args, { cwd: project, env: testEnvironment(home) })
  git('init', '-q')
  git(
    '-c',
    'user.name=Sunshine',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'First'
  )
  const { repo } = await client.call('repo.add', { path: project })
  const { worktrees } = await client.call('worktree.list')
  const tree = worktrees.find((r) => r.repoId === repo.id)
  assert.ok(tree)
  const { terminal } = await client.call('terminal.create', { worktree: `id:${tree.id}` })
  let text = ''
  let failure
  const mux = terminalMultiplex(
    client,
    () => {},
    (frame) => {
      if (frame.opcode === Op.Output) {
        text += new TextDecoder().decode(frame.payload)
      }
    },
    (error) => {
      failure = error
    },
    crypto.randomUUID()
  )
  await mux.attach(1, terminal.handle)
  await mux.input(1, "printf 'Sunshine_%s\\n' '终端已连接'\r")
  await until(() => {
    if (failure) {
      throw failure
    }
    return text.includes('Sunshine_终端已连接')
  }, 'real terminal output')
  await mux.detach(1)
  await mux.close()
  console.log('PASS packaged session, project, Git and binary PTY')
}

async function stopPackagedDaemon(pid, executable) {
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    return
  }
  const proc = `/proc/${pid}/exe`
  try {
    if ((await readlink(proc)) !== executable) {
      return
    }
    process.kill(pid, 'SIGTERM')
    for (let i = 0; i < 100; i++) {
      await delay(50)
      if ((await readlink(proc)) !== executable) {
        return
      }
    }
    throw new Error('The packaged test daemon did not stop')
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ESRCH') {
      throw error
    }
  }
}

async function verify() {
  assert.match(process.env.XAUTHORITY ?? '', /xvfb-run\./)
  const host = await temporaryRuntime()
  const { home, profile } = host
  const install = join(await realpath(home), '应用 My Applications')
  const app = join(install, name)
  const env = {
    ...testEnvironment(home),
    PATH: '/usr/bin:/bin',
    DISPLAY: process.env.DISPLAY,
    XAUTHORITY: process.env.XAUTHORITY,
    GDK_BACKEND: 'x11',
    GSK_RENDERER: 'cairo',
    GTK_A11Y: 'none',
    SHELL: '/bin/bash',
    XDG_RUNTIME_DIR: home
  }
  const executable = join(app, 'v2/bin/sunshined')
  let child
  let client
  let daemonPid
  try {
    await mkdir(install)
    execFileSync('tar', ['-xzf', archive, '-C', install])
    execFileSync(join(app, 'register-linux'), { cwd: home, env })
    const entry = await readFile(join(home, 'applications', `${id}.nsh.desktop`), 'utf8')
    assert.ok(entry.includes(`Exec="${app}/${name}"`))
    assert.ok(entry.includes(`Icon=${app}/${id}.png`))
    child = spawn(join(app, name), [], { cwd: home, env, stdio: 'inherit', detached: true })
    async function until(condition, label) {
      const limit = Date.now() + 25000
      while (!(await condition())) {
        assert.equal(child.exitCode, null, `Exited during ${label}`)
        assert.equal(child.signalCode, null, `Killed during ${label}`)
        assert.ok(Date.now() < limit, `Timed out waiting for ${label}`)
        await delay(100)
      }
    }
    const info = join(profile, 'sunshine-runtime.json')
    await until(() => existsSync(info), 'packaged runtime')
    const meta = JSON.parse(await readFile(info, 'utf8'))
    daemonPid = meta.pid
    const url = meta.transports.find((t) => t.kind === 'websocket').endpoint
    assert.match(url, /^ws:\/\/127\.0\.0\.1:\d+$/)
    client = await connectDesktop(`${url}/local-ws`, { Authorization: `Bearer ${meta.authToken}` })
    const status = await client.call('status.get')
    assert.equal(status.pid, daemonPid)
    const exe = await readlink(`/proc/${status.pid}/exe`)
    assert.equal(exe, executable)
    assert.equal(
      existsSync(join(app, 'out/runtimes')),
      false,
      'Bundled Node runtime must not be packaged'
    )
    assert.equal(existsSync(join(app, 'out/orcad')), false, 'Legacy out/orcad must not be packaged')
    console.log('PASS desktop entry, automatic startup on C++20 sunshined and loopback RPC')
    const cli = await client.call('cli.install')
    assert.equal(cli.state, 'installed')
    execFileSync(cli.commandPath, ['--help'], { cwd: home, env, timeout: 10000 })
    const open = JSON.parse(
      execFileSync(cli.commandPath, ['open', '--json'], {
        cwd: home,
        env,
        timeout: 10000,
        encoding: 'utf8'
      })
    )
    assert.equal(open.ok, true)
    assert.equal(open.result.suppressedBackground, true)
    assert.equal(open.result.opened, false)
    assert.equal(open.result.launcherPath, join(app, name))
    console.log(
      'PASS installed CLI resolves its packaged desktop while background launch remains suppressed'
    )
    assert.equal((await client.call('cli.remove')).state, 'not_installed')
    console.log('PASS packaged CLI install, isolated invocation and uninstall')
    await exercise(client, home, until)
    await delay(900)
    await mkdir(join(root, 'out/nsh-linux'), { recursive: true })
    execFileSync('import', ['-window', 'root', output], { env })
    assert.ok((await readFile(output)).length > 12000, 'Missing packaged window')
    console.log(`PASS Linux package screenshot ${output}`)
  } finally {
    try {
      client?.close()
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit')
        process.kill(-child.pid, 'SIGTERM')
        await exit
      }
    } finally {
      await stopPackagedDaemon(daemonPid, executable).finally(host.cleanup)
    }
  }
}
if (process.argv[3] === '--isolated') {
  await verify()
  console.log('PASS packaged daemon and temporary profile cleanup')
} else {
  execFileSync(
    'xvfb-run',
    [
      '-a',
      '-s',
      '-screen 0 1600x1000x24 -noreset',
      process.execPath,
      '--import',
      'tsx',
      import.meta.filename,
      archive,
      '--isolated'
    ],
    { cwd: root, env: testEnvironment(), stdio: 'inherit' }
  )
}
