import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import {
  getDaemonPidPath,
  getDaemonSocketPath,
  getDaemonTokenPath
} from '../../src/main/daemon/launch/daemon-spawner.ts'
import { stageLocales } from './stage-locales.mjs'
import { DaemonClient } from '../../src/main/daemon/transport/client/daemon-client.ts'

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

export async function temporaryRuntime(
  lan = false,
  environment = testEnvironment(),
  directory = tmpdir()
) {
  await stageLocales()
  const home = await mkdtemp(join(directory, 'sunshine-live-'))
  const profile = join(home, '.sunshine-v2')

  let runtimeFault = false
  let server
  async function start() {
    if (server) {
      throw new Error('Test host already running')
    }
    const daemon = spawn(
      process.execPath,
      [join(import.meta.dirname, 'sunshine-headless-daemon.mjs'), ...(lan ? ['--lan'] : [])],
      {
        env: {
          ...environment,
          CODEX_HOME: undefined,
          CLAUDE_CONFIG_DIR: undefined,
          AGY_HOME: undefined,
          GEMINI_CLI_HOME: undefined,
          HOME: home,
          USERPROFILE: home,
          GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
          ORCA_USER_DATA: profile,
          XDG_CACHE_HOME: home,
          XDG_DATA_HOME: home,
          XDG_CONFIG_HOME: home
        },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )
    let previous = ''
    daemon.stderr.setEncoding('utf8')
    daemon.stderr.on('data', (chunk) => {
      const recent = previous + chunk
      if (
        /Maximum call stack size exceeded|subscription cleanup failed|UnhandledPromiseRejection/.test(
          recent
        )
      ) {
        runtimeFault = true
      }
      previous = recent.slice(-100)
      process.stderr.write(chunk)
    })
    const exit = once(daemon, 'close')

    server = { daemon, exit }
    const deadline = Date.now() + 30000
    while (
      daemon.exitCode === null &&
      daemon.signalCode === null &&
      daemon.stdout.readableLength === 0
    ) {
      if (Date.now() > deadline) {
        throw new Error('Timed out waiting for test host startup')
      }
      await delay(50)
    }
    assert.equal(daemon.exitCode, null)
    assert.equal(daemon.signalCode, null)
    daemon.stdout.resume()
    const meta = JSON.parse(await readFile(join(profile, 'orca-runtime.json'), 'utf8'))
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
    // orcad normally leaves the persistent terminal host alive across restarts.
    const dir = join(profile, 'daemon')
    const pidPath = getDaemonPidPath(dir)
    if (existsSync(pidPath)) {
      const pty = new DaemonClient({
        socketPath: getDaemonSocketPath(dir),
        tokenPath: getDaemonTokenPath(dir)
      })
      let shutdownError
      try {
        await pty.ensureConnectedWithin(5000)
        await pty.request('shutdown', { killSessions: true }, 5000)
      } catch (error) {
        shutdownError = error
      } finally {
        pty.disconnect()
      }
      for (let i = 0; i < 100 && existsSync(pidPath); i++) {
        await delay(50)
      }
      if (existsSync(pidPath)) {
        throw shutdownError ?? new Error('Temporary PTY host still running')
      }
      console.log('PASS temporary PTY host shutdown')
    }
    await rm(home, { force: true, recursive: true, maxRetries: 3 })
    assert.equal(runtimeFault, false, 'Background failure in the isolated runtime')
  }

  return { home, profile, start, stop, cleanup }
}
