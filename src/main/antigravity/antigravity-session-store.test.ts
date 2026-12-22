import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ANTIGRAVITY_LAUNCH_SPEC } from './antigravity-acp-launch-spec'
import { resolveAntigravityBrainDir } from './antigravity-brain-paths'
import { stageAntigravitySessionMigration } from './antigravity-session-migration'
import { findAntigravitySessionTranscript } from './antigravity-transcript-import'
import {
  antigravitySessionSlotDir,
  resolveAntigravitySessionSlot
} from './antigravity-legacy-paths'
import { stripAntigravitySessionSlotDir } from './antigravity-session-slot-cleanup'

const dirs: string[] = []
const makeRoot = async (prefix: string) => {
  const root = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(root)
  const [dataDir, userHome] = [join(root, 'orca-data'), join(root, 'home')]
  const geminiDir = join(userHome, '.gemini')
  return {
    root,
    dataDir,
    userHome,
    geminiDir,
    canonical: join(geminiDir, 'antigravity-cli')
  }
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

// Exercise the same migration transaction used to open an archived chat in a local terminal.
async function stage(input: {
  dataDirectory: string
  sessionId: string
  canonicalAppDataDir: string
  resumeNativeId: string
  assertCurrent?: () => void
}) {
  const slotDir = antigravitySessionSlotDir(input.dataDirectory, input.sessionId)
  await mkdir(join(slotDir, 'conversations'), { recursive: true })
  const transaction = await stageAntigravitySessionMigration(
    input.canonicalAppDataDir,
    slotDir,
    input.resumeNativeId,
    true,
    process.platform,
    input.assertCurrent
  )
  return { slotDir, commitMigration: transaction?.commit, discardMigration: transaction?.discard }
}

describe('archived agy conversations', () => {
  it('strips a closed slot holding only a unified login down to its conversations', async () => {
    const { root } = await makeRoot('orca-agy-unified-strip-')
    const slot = join(root, 'slot')
    await mkdir(join(slot, 'conversations'), { recursive: true })
    const login = [
      'antigravity-oauth-token-unified',
      'antigravity-oauth-token-unified.1-a.tmp',
      'antigravity-oauth-token-unified-session'
    ]
    for (const name of [...login, join('conversations', 'c.db')]) {
      await writeFile(join(slot, name), '{}')
    }

    expect(await stripAntigravitySessionSlotDir(slot)).toBe(true)
    expect(await readdir(slot)).toEqual(['conversations'])
  })

  it('re-stages uncommitted migration on retry, copies swarm/subagent brains, guards concurrent DB/brain writes, and respects cancel', async () => {
    const { dataDir, canonical } = await makeRoot('orca-agy-mig-')
    const convId = 'f4a656b3-6007-4ca0-8b42-e3223c31ac7b'
    const childId = 'a1b2c3d4-6007-4ca0-8b42-e3223c31ac7b'
    const swarmId = 'c1d2e3f4-6007-4ca0-8b42-e3223c31ac7b'
    await mkdir(join(canonical, 'conversations'), { recursive: true })
    await mkdir(join(canonical, 'brain', convId, '.system_generated', 'subagents'), {
      recursive: true
    })
    await mkdir(join(canonical, 'brain', convId, '.system_generated', 'swarm'), {
      recursive: true
    })
    await mkdir(join(canonical, 'brain', childId), { recursive: true })
    await mkdir(join(canonical, 'brain', swarmId), { recursive: true })
    const srcDb = join(canonical, 'conversations', `${convId}.db`)
    await writeFile(srcDb, 'v1')
    await writeFile(
      join(canonical, 'brain', convId, '.system_generated', 'subagents', `${childId}.json`),
      '{}'
    )
    await writeFile(
      join(canonical, 'brain', convId, '.system_generated', 'swarm', 'members.json'),
      JSON.stringify({ members: { worker: { conversation_id: swarmId, role: 'worker' } } })
    )
    await writeFile(join(canonical, 'brain', childId, 'child.txt'), 'child-brain')
    await writeFile(join(canonical, 'brain', swarmId, 'swarm.txt'), 'swarm-brain')

    const base = {
      dataDirectory: dataDir,
      canonicalAppDataDir: canonical,
      resumeNativeId: convId
    }
    // 1. Cancelled migration stops before staging DB and never resurrects stale brain files on retry.
    let checks = 0
    await expect(
      stage({
        ...base,
        sessionId: 'chat-cancel',
        assertCurrent: () => {
          if (++checks >= 3) {
            throw new Error('cancelled')
          }
        }
      })
    ).rejects.toThrow('cancelled')
    const cancelSlot = antigravitySessionSlotDir(dataDir, 'chat-cancel')
    await expect(lstat(join(cancelSlot, 'conversations', `${convId}.db`))).rejects.toThrow()
    await mkdir(join(cancelSlot, 'brain', convId), { recursive: true })
    await writeFile(join(cancelSlot, 'brain', convId, 'stale.txt'), 'old')
    const retried = await stage({ ...base, sessionId: 'chat-cancel' })
    await expect(lstat(join(retried.slotDir, 'brain', convId, 'stale.txt'))).rejects.toThrow()

    // 2. Uncommitted attempt leaves .migrating; cancelled commit preserves canonical & marker; retry commits cleanly.
    let cancelCommit = false
    const first = await stage({
      ...base,
      sessionId: 'chat-retry',
      assertCurrent: () => {
        if (cancelCommit) {
          throw new Error('commit-cancelled')
        }
      }
    })
    expect(first.commitMigration).toBeDefined()
    expect(await readFile(join(first.slotDir, 'brain', swarmId, 'swarm.txt'), 'utf8')).toBe(
      'swarm-brain'
    )
    cancelCommit = true
    await expect(first.commitMigration!()).rejects.toThrow('commit-cancelled')
    expect(await readFile(srcDb, 'utf8')).toBe('v1')
    await writeFile(srcDb, 'v2-from-terminal')
    const second = await stage({ ...base, sessionId: 'chat-retry' })
    expect(await readFile(join(second.slotDir, 'conversations', `${convId}.db`), 'utf8')).toBe(
      'v2-from-terminal'
    )
    await second.commitMigration!()
    await expect(lstat(srcDb)).rejects.toThrow()
    expect((await stage({ ...base, sessionId: 'chat-retry' })).commitMigration).toBeUndefined()

    // 3. Concurrent DB WAL write or late brain artifact prevents deleting modified canonical source.
    const conv2 = 'b4a656b3-6007-4ca0-8b42-e3223c31ac7b'
    const srcDb2 = join(canonical, 'conversations', `${conv2}.db`)
    await writeFile(srcDb2, 'turn-1-2')
    const staged = await stage({
      ...base,
      sessionId: 'chat-race',
      resumeNativeId: conv2
    })
    await writeFile(join(canonical, 'conversations', `${conv2}.db-wal`), 'turn-3-wal')
    await staged.commitMigration!()
    expect(await readFile(srcDb2, 'utf8')).toBe('turn-1-2')

    const conv3 = 'd4a656b3-6007-4ca0-8b42-e3223c31ac7b'
    const srcDb3 = join(canonical, 'conversations', `${conv3}.db`)
    const lateBrain = join(canonical, 'brain', conv3, 'late.txt')
    await mkdir(join(canonical, 'brain', conv3), { recursive: true })
    await writeFile(srcDb3, 'db-3')
    await writeFile(join(canonical, 'brain', conv3, 'early.txt'), 'early')
    const staged3 = await stage({
      ...base,
      sessionId: 'chat-brain-race',
      resumeNativeId: conv3
    })
    await writeFile(lateBrain, 'late-artifact')
    await staged3.commitMigration!()
    expect(await readFile(lateBrain, 'utf8')).toBe('late-artifact')
  })

  it('discards uncommitted migrations while preserving shared child conversations', async () => {
    const { dataDir, canonical } = await makeRoot('orca-agy-discard-')
    const convA = 'e1a656b3-6007-4ca0-8b42-e3223c31ac7b'
    const subA = 'e2a656b3-6007-4ca0-8b42-e3223c31ac7b'
    await mkdir(join(canonical, 'conversations'), { recursive: true })
    await mkdir(join(canonical, 'brain', convA, '.system_generated', 'subagents'), {
      recursive: true
    })
    await mkdir(join(canonical, 'brain', subA), { recursive: true })
    await writeFile(join(canonical, 'conversations', `${convA}.db`), 'canon-a')
    await writeFile(join(canonical, 'conversations', `${convA}.db-wal`), 'wal-a')
    await writeFile(
      join(canonical, 'brain', convA, '.system_generated', 'subagents', `${subA}.json`),
      '{}'
    )
    await writeFile(join(canonical, 'brain', subA, 'note.txt'), 'sub-a')

    const base = {
      dataDirectory: dataDir,
      sessionId: 'chat-replaced',
      canonicalAppDataDir: canonical
    }
    let cancelled = false
    const stagedA = await stage({
      ...base,
      resumeNativeId: convA,
      assertCurrent: () => {
        if (cancelled) {
          throw new Error('cancelled')
        }
      }
    })
    expect(await readFile(join(stagedA.slotDir, 'conversations', `${convA}.db`), 'utf8')).toBe(
      'canon-a'
    )
    expect(
      await lstat(join(stagedA.slotDir, 'conversations', `${convA}.db.migrating`))
    ).toBeTruthy()
    // Cancelled discard leaves staged files untouched.
    cancelled = true
    await expect(stagedA.discardMigration!()).rejects.toThrow('cancelled')
    expect(await readFile(join(stagedA.slotDir, 'conversations', `${convA}.db`), 'utf8')).toBe(
      'canon-a'
    )
    // Active discard removes only convA's own staged DB/marker/brain and preserves shared child brains.
    cancelled = false
    await stagedA.discardMigration!()
    await expect(lstat(join(stagedA.slotDir, 'conversations', `${convA}.db`))).rejects.toThrow()
    await expect(lstat(join(stagedA.slotDir, 'conversations', `${convA}.db-wal`))).rejects.toThrow()
    await expect(
      lstat(join(stagedA.slotDir, 'conversations', `${convA}.db.migrating`))
    ).rejects.toThrow()
    await expect(lstat(join(stagedA.slotDir, 'brain', convA))).rejects.toThrow()
    expect(await readFile(join(stagedA.slotDir, 'brain', subA, 'note.txt'), 'utf8')).toBe('sub-a')
    expect(await readFile(join(canonical, 'conversations', `${convA}.db`), 'utf8')).toBe('canon-a')
  })

  it('resolves overridden brain directories and transcripts in legacy isolated stores', async () => {
    const { dataDir, userHome, geminiDir } = await makeRoot('orca-agy-fork-')
    expect('sharedServer' in ANTIGRAVITY_LAUNCH_SPEC).toBe(false)
    expect('sharedToolProcess' in ANTIGRAVITY_LAUNCH_SPEC).toBe(false)

    // Go flag semantics: last --app-data-dir wins when Orca-home args precede per-chat slot args.
    const testEnv = { HOME: userHome, USERPROFILE: userHome }
    const wrapperHome = join(userHome, 'wrapper', 'home')
    const wrapperEnv = { HOME: wrapperHome, USERPROFILE: wrapperHome }
    const { appDataArg } = resolveAntigravitySessionSlot(dataDir, 'chat-parent', geminiDir)
    const slotArgs = ['--gemini-dir', geminiDir, '--app-data-dir', appDataArg]
    const parentSlot = antigravitySessionSlotDir(dataDir, 'chat-parent')
    expect(
      resolveAntigravityBrainDir({
        args: ['acp', '--app-data-dir', 'antigravity-acp', ...slotArgs],
        env: testEnv
      })
    ).toBe(join(parentSlot, 'brain'))
    // An `agy` wrapper that re-exports HOME still opens the slot Orca prepared.
    expect(
      resolveAntigravityBrainDir({
        args: ['acp', ...slotArgs],
        env: wrapperEnv
      })
    ).toBe(join(parentSlot, 'brain'))

    // History lookup finds transcripts stored only in the per-session slot.
    const parentConv = '11111111-6007-4ca0-8b42-e3223c31ac7b'
    const slotLogDir = join(parentSlot, 'brain', parentConv, '.system_generated', 'logs')
    await mkdir(slotLogDir, { recursive: true })
    const slotTranscript = join(slotLogDir, 'transcript_full.jsonl')
    await writeFile(slotTranscript, '{"step":1}\n')
    expect(
      await findAntigravitySessionTranscript({
        sessionId: 'chat-parent',
        providerSessionId: parentConv,
        accountHome: { variable: 'GEMINI_HOME', path: geminiDir },
        launchEnv: testEnv,
        dataDirectory: dataDir
      })
    ).toBe(slotTranscript)
  })

  it('guards aliased canonical plugin_bin from deletion and strips only real slot copies and swap backups at rest', async () => {
    const { dataDir, userHome, canonical } = await makeRoot('orca-agy-plugin-bin-guard-')
    await mkdir(canonical, { recursive: true })
    if (process.platform !== 'win32') {
      const aliasedSlot = antigravitySessionSlotDir(dataDir, 'chat-aliased')
      const nestedTarget = join(aliasedSlot, 'plugin_bin', 'nested')
      await mkdir(nestedTarget, { recursive: true })
      await writeFile(join(nestedTarget, 'keep'), 'precious')
      await symlink(nestedTarget, join(canonical, 'plugin_bin'))
      await stripAntigravitySessionSlotDir(aliasedSlot, userHome)
      expect(await stripAntigravitySessionSlotDir(aliasedSlot, userHome)).toBe(false)
      expect(await readFile(join(nestedTarget, 'keep'), 'utf8')).toBe('precious')
      await rm(join(canonical, 'plugin_bin'), { force: true })

      const emptyAliasSlot = antigravitySessionSlotDir(dataDir, 'chat-empty-aliased')
      await mkdir(join(emptyAliasSlot, 'plugin_bin'), { recursive: true })
      await symlink(join(emptyAliasSlot, 'plugin_bin'), join(canonical, 'plugin_bin'))
      await stripAntigravitySessionSlotDir(emptyAliasSlot, userHome)
      expect((await lstat(join(emptyAliasSlot, 'plugin_bin'))).isDirectory()).toBe(true)
      expect((await lstat(join(emptyAliasSlot, 'plugin_bin'))).isSymbolicLink()).toBe(false)
      await rm(join(canonical, 'plugin_bin'), { force: true })

      // Same alias protection holds for Orca-owned homes during idle strip.
      const orcaHomeCanon = join(dataDir, 'antigravity-agy-chat', 'antigravity-acp')
      await mkdir(orcaHomeCanon, { recursive: true })
      const orcaAliasedSlot = antigravitySessionSlotDir(dataDir, 'chat-orca-aliased')
      const orcaNested = join(orcaAliasedSlot, 'plugin_bin', 'nested')
      await mkdir(orcaNested, { recursive: true })
      await writeFile(join(orcaNested, 'keep'), 'orca-precious')
      await symlink(orcaNested, join(orcaHomeCanon, 'plugin_bin'))
      expect(await stripAntigravitySessionSlotDir(orcaAliasedSlot, userHome)).toBe(false)
      expect(await readFile(join(orcaNested, 'keep'), 'utf8')).toBe('orca-precious')
      await rm(join(orcaHomeCanon, 'plugin_bin'), { force: true })
    }

    // Strip at rest keeps shared symlinks (no churn) and removes real copies plus swap backups.
    const linkedSlot = antigravitySessionSlotDir(dataDir, 'chat-linked')
    await mkdir(linkedSlot, { recursive: true })
    await symlink(
      canonical,
      join(linkedSlot, 'plugin_bin'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await stripAntigravitySessionSlotDir(linkedSlot, userHome)
    expect(await stripAntigravitySessionSlotDir(linkedSlot, userHome)).toBe(false)
    expect((await lstat(join(linkedSlot, 'plugin_bin'))).isSymbolicLink()).toBe(true)

    const idleLegacy = antigravitySessionSlotDir(dataDir, 'chat-idle-legacy')
    await mkdir(join(idleLegacy, 'plugin_bin', 'gmail'), { recursive: true })
    await writeFile(join(idleLegacy, 'plugin_bin', 'gmail', 'gmail'), 'idle-bloat')
    await mkdir(join(idleLegacy, '.plugin_bin.999-abc.old'), { recursive: true })
    await writeFile(join(idleLegacy, '.plugin_bin.999-abc.old', 'stale'), 'leftover')
    expect(await stripAntigravitySessionSlotDir(idleLegacy, userHome)).toBe(true)
    await expect(lstat(join(idleLegacy, 'plugin_bin'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(lstat(join(idleLegacy, '.plugin_bin.999-abc.old'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    expect(await stripAntigravitySessionSlotDir(idleLegacy, userHome)).toBe(false)
  })
})
