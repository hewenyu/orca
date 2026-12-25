import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const home = import.meta.dirname
assert.equal(process.env.HOME, home)
assert.equal(process.cwd(), join(home, 'Sunshine'))
assert.equal(process.env.ORCA_USER_DATA_PATH, join(home, '.sunshine-v2'))
assert.ok(process.env.ORCA_AGENT_SESSION_ID)
const cli = process.env.SUNSHINE_CLI_COMMAND
assert.ok(cli)
try {
  mkdirSync(join(home, 'worker-requested'))
} catch (error) {
  if (error.code === 'EEXIST') {
    process.exit(0)
  }
  throw error
}
const prompt =
  'Use the Write tool once to create a file worker-note.txt in the current directory with content SUN_READY. Do not use any other tool. If permission is denied, do not retry. This is an isolated local test.'
const result = spawnSync(
  cli,
  [
    'orchestration',
    'worker-start',
    '--spec',
    prompt,
    '--worktree',
    'current',
    '--agent',
    'claude',
    '--json'
  ],
  { encoding: 'utf8', timeout: 80000 }
)
assert.equal(result.status, 0)
assert.equal(JSON.parse(result.stdout).ok, true)
writeFileSync(join(home, 'worker-started'), 'ok')
