import { results, readMatch } from '../desktop/vault/records.ts'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export async function vaultFixture(home, client, path) {
  const elsewhere = join(home, 'Other')
  await mkdir(elsewhere)
  for (const [cwd, keyword] of [
    [path, 'SUN_HISTORY'],
    [elsewhere, 'OTHER_WINDOW']
  ]) {
    const cli = spawnSync(
      'claude',
      [
        '-p',
        `Reply only with ${keyword}.`,
        '--output-format',
        'json',
        '--no-chrome',
        '--tools',
        ''
      ],
      {
        cwd,
        env: {
          PATH: process.env.PATH,
          HOME: home,
          USERPROFILE: home,
          XDG_CONFIG_HOME: home,
          XDG_DATA_HOME: home,
          XDG_CACHE_HOME: home,
          LANG: 'C.UTF-8',
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
        },
        timeout: 30000,
        killSignal: 'SIGKILL',
        stdio: 'pipe'
      }
    )
    if (cli.error) {
      throw cli.error
    }
  }
  const read = async () =>
    (await client.call('aiVault.listSessions', { force: true, limit: 100 })).sessions.filter(
      (s) => s.agent === 'claude'
    )
  const before = await read()
  const original = before.find((s) => s.cwd === path)
  const other = before.find((s) => s.cwd === elsewhere)
  assert.ok(original?.previewMessages.some((m) => m.text.includes('SUN_HISTORY')))
  assert.ok(other)
  assert.equal((await client.call('aiVault.searchStatus')).enabled, false)
  await client.call('aiVault.setSearchEnabled', { enabled: true })
  try {
    const answer = await client.call('aiVault.searchSessions', {
      query: 'SUN_HISTORY',
      scope: 'conversation',
      freshness: 'wait-until-current',
      filters: { scopePaths: [path], agents: ['claude'] }
    })
    const { matches } = results(answer, [], [path])
    assert.equal(matches.length, 1)
    const hit = matches[0]
    assert.equal(hit.session, undefined)
    assert.equal((await readMatch(client, hit)).id, original.id)
    await assert.rejects(
      readMatch(client, { ...hit, lookupPath: other.filePath }),
      /indexed session changed/
    )
    console.log('PASS resolved a search hit outside the loaded page and refused a different source')
  } finally {
    await client.call('aiVault.setSearchEnabled', { enabled: false })
    await client.call('aiVault.clearSearchIndex')
  }
  return {
    async during() {},
    async verify() {
      const after = await read()
      assert.ok(!after.some((s) => s.sessionId === original.sessionId))
      assert.ok(after.some((s) => s.sessionId === other.sessionId))
      assert.equal((await client.call('aiVault.searchStatus')).enabled, false)
      console.log('PASS only the confirmed temporary transcript was removed, indexing is off')
    }
  }
}
