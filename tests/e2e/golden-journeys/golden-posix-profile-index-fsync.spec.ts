import { mkdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { loadOrCreateProfileIndex } from '../../../src/main/orca-profiles/profile-index-store'
import { test } from '../desktop/electron-fixtures/orca-app'
import { expect } from '@stablyai/playwright-test'

test.skip(process.platform === 'win32', 'Restrictive-umask fsync regression is POSIX-only')

test('recreates a fresh profile index on disk with a restrictive umask @posix-profile-index-golden', async ({
  orcaPage
}, info) => {
  const userDataDir = info.outputPath('local-index')
  mkdirSync(userDataDir, { recursive: true })
  const indexPath = path.join(userDataDir, 'orca-profile-index.json')
  // Clear owner-write in the umask to reproduce r+ fsync failing with EACCES.
  const originalUmask = process.umask(0o200)
  try {
    const listed = loadOrCreateProfileIndex(userDataDir)
    expect(listed.profiles.length).toBeGreaterThan(0)
    // Require persisted complete data; an in-memory list cannot prove fsync survived.
    const persisted = JSON.parse(readFileSync(indexPath, 'utf-8'))
    expect(persisted.activeProfileId).toBe(listed.activeProfileId)
    expect(persisted.profiles.map((profile: { id: string }) => profile.id)).toEqual(
      listed.profiles.map((profile) => profile.id)
    )
    // Require owner-write cleared to prove this is the restrictive-umask write, not startup’s index.
    expect(statSync(indexPath).mode & 0o200).toBe(0)
  } finally {
    process.umask(originalUmask)
  }
  await orcaPage.evaluate(() => window.__store!.getState().openSettingsPage())
  await expect(orcaPage.getByPlaceholder('Search settings')).toBeVisible()
})
