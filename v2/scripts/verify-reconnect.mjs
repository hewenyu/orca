import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { temporaryRuntime, testEnvironment } from './live-daemon.mjs'

const host = await temporaryRuntime()
const { home } = host
const root = join(import.meta.dirname, '../..')
const output = join(root, 'out/nsh-linux')
const before = 'sunshine-connected.png'
const after = 'sunshine-reconnected.png'
try {
  await mkdir(output, { recursive: true })
  await host.start()
  const test = spawn(
    'xvfb-run',
    [
      '-a',
      '-s',
      '-screen 0 1600x1000x24',
      'nsh',
      'test',
      '--target',
      'linux',
      join(root, 'v2/tests/reconnect.test.tsx')
    ],
    {
      cwd: home,
      env: {
        ...testEnvironment(home),
        PATH: `${root}/v2/bin:${process.env.PATH}`,
        ORCA_BACKGROUND_LAUNCH: '1'
      },
      stdio: 'inherit',
      timeout: 75000
    }
  )
  const exit = once(test, 'exit')
  while (test.exitCode === null && test.signalCode === null && !existsSync(join(home, before))) {
    await delay(100)
  }
  await host.stop()
  const [status] = await exit
  assert.equal(status, 0, 'NSH failed to recover automatically')
  for (const name of [before, after]) {
    await copyFile(join(home, name), join(output, name))
  }
  console.log('PASS GTK observed a new daemon PID and restored the live subscription')
} finally {
  await host.cleanup()
}
