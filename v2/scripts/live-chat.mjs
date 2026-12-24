import assert from 'node:assert/strict'
import { glob, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Exercise signed-out CLI starts in a throwaway home. Do not pass the caller's
// provider env, auth helpers, SSH agent, shell startup or D-Bus session.
export function chatEnvironment() {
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
    ORCA_BACKGROUND_LAUNCH: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  }
}

export async function chatFixture(home, client, agent) {
  const cli = await client.call('cli.localAgentPaths')
  assert.equal(cli[agent]?.state, 'found', `Install ${agent} on PATH to run this test`)
  if (agent === 'codex') {
    return
  }
  const body = Buffer.alloc(400109)
  for (let index = 0; index < body.length; index++) {
    body[index] = (index * 13) % 251
  }
  await writeFile(join(home, 'review note.bin'), body)
  await writeFile(join(home, 'empty.txt'), '')
  const icon = await readFile(join(home, 'Sunshine/sun.png'))
  return {
    async during() {},
    async verify() {
      const files = await Array.fromAsync(
        glob(join(home, '.sunshine-v2/agent-session-attachments/*/*'))
      )
      const bytes = await Promise.all(files.map((file) => readFile(file)))
      assert.ok(
        bytes.some((value) => value.equals(body)),
        'Multi-chunk file differs from source'
      )
      assert.ok(
        bytes.some((value) => !value.length),
        'Missing empty upload'
      )
      assert.ok(
        bytes.some((value) => value.equals(icon)),
        'Image differs from source'
      )
      console.log('PASS verified multi-chunk and empty file and PNG upload contents')
    }
  }
}
