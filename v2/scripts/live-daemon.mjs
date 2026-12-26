import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { stageLocales } from './stage-locales.mjs'

const root = join(import.meta.dirname, '../..')

export function daemonExecutable() {
  if (process.env.SUNSHINE_TEST_BIN_DIR) {
    return join(process.env.SUNSHINE_TEST_BIN_DIR, 'sunshined')
  }
  const candidates = [
    join(root, 'cpp/build/sunshined'),
    join(root, 'cpp/build-clang/sunshined'),
    join(root, 'v2/bin/sunshined')
  ]
  const found = candidates.find((p) => existsSync(p))
  if (!found) {
    throw new Error('Build cpp/build/sunshined before running live verification')
  }
  return found
}

// Git routing, provider credentials, login helpers and D-Bus must stay outside the fixtures.
export function testEnvironment(home) {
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
    ...(home && {
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: home,
      XDG_CACHE_HOME: home,
      XDG_DATA_HOME: home
    }),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull,
    ORCA_BACKGROUND_LAUNCH: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  }
}

async function shutdownPtyHost(dir) {
  const pidPath = join(dir, 'pty.pid')
  const sockPath = join(dir, 'pty.sock')
  const tokenPath = join(dir, 'pty.token')
  if (!existsSync(pidPath) || !existsSync(sockPath)) {
    return
  }
  const token = existsSync(tokenPath) ? (await readFile(tokenPath, 'utf8')).trim() : ''
  await new Promise((resolve) => {
    const sock = createConnection(sockPath)
    const timer = setTimeout(() => {
      sock.destroy()
      resolve()
    }, 3000)
    sock.on('error', () => {
      clearTimeout(timer)
      resolve()
    })
    sock.on('connect', () => {
      sock.write(
        `${JSON.stringify({ id: 'stop-pty', token, authToken: token, cmd: 'shutdown', params: { killSessions: true } })}\n`
      )
    })
    sock.on('data', () => {
      clearTimeout(timer)
      sock.end()
      resolve()
    })
  })
  for (let i = 0; i < 60 && existsSync(pidPath); i++) {
    await delay(50)
  }
  if (existsSync(pidPath)) {
    const pid = Number.parseInt((await readFile(pidPath, 'utf8')).trim(), 10)
    if (Number.isFinite(pid) && pid > 1) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {}
    }
    for (let i = 0; i < 40 && existsSync(pidPath); i++) {
      await delay(50)
    }
  }
  console.log('PASS temporary PTY host shutdown')
}

export async function temporaryRuntime(
  lan = false,
  environment = testEnvironment(),
  directory = tmpdir()
) {
  await stageLocales()
  const home = await mkdtemp(join(directory, 'sunshine-live-'))
  const profile = join(home, '.sunshine')

  let server
  async function start() {
    if (server) {
      throw new Error('Test host already running')
    }
    const bin = daemonExecutable()
    const daemon = spawn(bin, ['--profile', profile, ...(lan ? ['--lan'] : [])], {
      env: {
        ...environment,
        CODEX_HOME: undefined,
        CLAUDE_CONFIG_DIR: undefined,
        AGY_HOME: undefined,
        GEMINI_CLI_HOME: undefined,
        HOME: home,
        USERPROFILE: home,
        GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
        SUNSHINE_USER_DATA: profile,
        ORCA_USER_DATA: profile,
        XDG_CACHE_HOME: home,
        XDG_DATA_HOME: home,
        XDG_CONFIG_HOME: home
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    daemon.stderr.setEncoding('utf8')
    daemon.stderr.on('data', (chunk) => process.stderr.write(chunk))
    const exit = once(daemon, 'close')
    server = { daemon, exit }
    const deadline = Date.now() + 30000
    while (
      daemon.exitCode === null &&
      daemon.signalCode === null &&
      daemon.stdout.readableLength === 0
    ) {
      if (Date.now() > deadline) {
        throw new Error('Timed out waiting for C++20 sunshined startup')
      }
      await delay(30)
    }
    assert.equal(daemon.exitCode, null, 'sunshined exited early')
    assert.equal(daemon.signalCode, null, 'sunshined killed early')
    daemon.stdout.resume()
    const meta = JSON.parse(await readFile(join(profile, 'sunshine-runtime.json'), 'utf8'))
    const published = meta.transports.find((t) => t.kind === 'websocket').endpoint
    const endpoint = lan ? published.replace('ws://0.0.0.0:', 'ws://127.0.0.1:') : published
    assert.match(endpoint, /^ws:\/\/127\.0\.0\.1:\d+$/)
    const url = `${endpoint}/local-ws`
    const headers = { Authorization: `Bearer ${meta.authToken}` }
    return { meta, endpoint, url, headers }
  }
  async function stop() {
    if (server) {
      const { daemon, exit } = server
      daemon.kill('SIGTERM')
      await exit
      server = undefined
    }
  }
  async function cleanup() {
    await stop()
    await shutdownPtyHost(join(profile, 'daemon'))
    await rm(home, { force: true, recursive: true, maxRetries: 3 })
  }

  return { home, profile, start, stop, cleanup }
}
