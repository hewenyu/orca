#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = fileURLToPath(new URL('../../out/orcad/', import.meta.url))
const runtime = readFileSync(join(directory, '.runtime-node'), 'utf8').trim()
if (!/^[a-f0-9]{64}$/.test(runtime)) {
  throw new Error('Invalid daemon runtime marker. Rebuild with pnpm build:orcad.')
}
const executable = join(
  directory,
  '..',
  'runtimes',
  `node-${runtime}`,
  process.platform === 'win32' ? 'node.exe' : 'bin/node'
)
const profile = resolve(process.env.ORCA_USER_DATA || join(homedir(), '.sunshine-v2'))
mkdirSync(profile, { recursive: true, mode: 0o700 })
const server = spawn(
  executable,
  [
    join(directory, 'orcad-server.js'),
    '--bind',
    process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1',
    '--refuse-public',
    '--port',
    '0',
    '--no-pairing',
    '--json'
  ],
  {
    env: {
      ...process.env,
      ORCA_USER_DATA: profile,
      ORCA_VERSION: JSON.parse(
        readFileSync(new URL('../desktop/nsh.json', import.meta.url), 'utf8')
      ).version,
      ORCA_BACKGROUND_LAUNCH: '1',
      SUNSHINE_LOCAL_DESKTOP: '1'
    },
    stdio: ['ignore', 'inherit', 'inherit']
  }
)
server.once('error', (error) => {
  console.error('Cannot launch daemon. Run pnpm build:orcad first.', error.message)
  process.exitCode = 1
})
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.kill(signal))
}
server.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGTERM' ? 0 : 1)
})
