import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { closeTestStores, createStore, testState, writeDataFile } from './persistence-test-harness'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

describe('local status bar preferences', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'yueban-status-bar-'))
    installFakeAppEnvironment({ getPath: () => testState.dir })
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  const legacyProfile = () => ({
    schemaVersion: 1,
    repos: [],
    worktreeMeta: {},
    settings: {},
    ui: {},
    githubCache: { pr: {}, issue: {} },
    workspaceSession: {}
  })

  it('keeps a status bar selection saved on a fresh profile when the profile is reopened', async () => {
    const store = createStore()
    store.updateUI({ statusBarItems: ['ports', 'resource-usage'] })
    await store.flushAsync()
    await closeTestStores()
    expect(createStore().getUI().statusBarItems).toEqual(['ports', 'resource-usage'])
  })

  it('discards retired provider items and account notices while preserving local choices after reload', async () => {
    writeDataFile({
      ...legacyProfile(),
      ui: {
        statusBarItems: ['claude', 'ports', 'codex', 'antigravity', 'deepseek', 'memory', 'ports'],
        _portsStatusBarDefaultAdded: true,
        _gitBlameStatusBarDefaultAdded: true,
        _cursorStatusBarDefaultAdded: true,
        usagePercentageDisplay: 'remaining',
        usageEmptyStateDismissed: false,
        claudeAccountSignInNoticeSeen: false,
        statusBarUsageFormat: { template: '{remaining}' }
      }
    })
    const store = createStore()
    expect(store.getUI().statusBarItems).toEqual(['ports', 'resource-usage'])
    await store.flushAsync()
    await closeTestStores()
    const ui = createStore().getUI()
    expect(ui.statusBarItems).toEqual(['ports', 'resource-usage'])
    for (const key of [
      '_cursorStatusBarDefaultAdded',
      'usagePercentageDisplay',
      'usageEmptyStateDismissed',
      'claudeAccountSignInNoticeSeen',
      'statusBarUsageFormat'
    ]) {
      expect(ui).not.toHaveProperty(key)
    }
  })
})
