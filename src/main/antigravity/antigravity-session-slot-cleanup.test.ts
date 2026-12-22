import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { stripAntigravitySessionSlotDir } from './antigravity-session-slot-cleanup'

it('cleans archived logins without reinstating, changing or removing a CLI login', async () => {
  const home = await mkdtemp(join(tmpdir(), 'yueban-agy-archive-'))
  const cli = join(home, '.gemini', 'antigravity-cli')
  const oldSlot = join(home, 'old-chat')
  const legacy = 'antigravity-oauth-token'
  try {
    await mkdir(cli, { recursive: true })
    await mkdir(oldSlot)
    await writeFile(join(oldSlot, 'transcript.jsonl'), 'history')
    // An unlinked, slot-local MCP file belongs to the Harness.
    await writeFile(join(oldSlot, 'mcp_oauth_tokens.json'), 'untouched')
    for (const existing of [false, true]) {
      if (existing) {
        await writeFile(join(cli, legacy), 'local')
      }
      for (const name of [
        legacy,
        `${legacy}-unified`,
        `${legacy}-unified-session`,
        `${legacy}.stale.tmp`
      ]) {
        await writeFile(join(oldSlot, name), 'retired')
      }
      expect(await stripAntigravitySessionSlotDir(oldSlot, home)).toBe(true)
      expect((await readdir(oldSlot)).sort()).toEqual(['mcp_oauth_tokens.json', 'transcript.jsonl'])
      expect(await readFile(join(oldSlot, 'mcp_oauth_tokens.json'), 'utf8')).toBe('untouched')
      expect(await readdir(cli)).toEqual(existing ? [legacy] : [])
      if (existing) {
        expect(await readFile(join(cli, legacy), 'utf8')).toBe('local')
      }
    }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
