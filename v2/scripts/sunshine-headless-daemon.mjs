#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { packagedNodeRuntimePath } from '../../config/scripts/orcad-distribution/prebuilds/build-orcad-node.mjs'
import { currentTarget } from '../../config/scripts/orcad-distribution/prebuilds/server-build-target.mjs'
import { ORCAD_SERVER_ENTRY_FILENAME } from '../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'

const directory = resolve(import.meta.dirname, '../../out/orcad')
const profile = resolve(process.env.ORCA_USER_DATA || join(homedir(), '.sunshine-v2'))
mkdirSync(profile, { recursive: true, mode: 0o700 })
const server = spawn(
  packagedNodeRuntimePath(directory, currentTarget()),
  [
    join(directory, ORCAD_SERVER_ENTRY_FILENAME),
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
