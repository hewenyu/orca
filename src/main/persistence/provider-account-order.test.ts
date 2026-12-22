import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaudeManagedAccount,
  CodexManagedAccount
} from '../../shared/agent-accounts/managed-account-types'
import { normalizeProviderAccountOrder } from '../../shared/agent-accounts/provider-account-order'
import { closeTestStores, createStore, testState, writeDataFile } from './persistence-test-harness'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

function account(id: string) {
  return { id, email: `${id}@example.com`, createdAt: 1, updatedAt: 1, lastAuthenticatedAt: 1 }
}

function claude(id: string): ClaudeManagedAccount {
  return { ...account(id), managedAuthPath: `/fixture/${id}`, authMethod: 'subscription-oauth' }
}

function codex(id: string): CodexManagedAccount {
  return { ...account(id), managedHomePath: `/fixture/${id}` }
}

describe('local CLI settings', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'yueban-cli-settings-'))
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('ignores old account bindings and quota controls across load, writes and restart', async () => {
    const retired = {
      claudeManagedAccounts: [claude('work')],
      codexManagedAccounts: [codex('review')],
      activeClaudeManagedAccountId: 'work',
      activeCodexManagedAccountId: 'review',
      automaticAccountSwitching: true,
      nativeChatAutoContinueAfterUsageLimit: true,
      claudeOAuthUsageEnabled: true,
      pausedAccounts: { claude: ['work'] },
      providerAccountOrder: { codex: ['review'] }
    }
    writeDataFile({ schemaVersion: 1, settings: retired })
    const store = createStore()
    const assertLocal = (settings: ReturnType<typeof store.getSettings>): void => {
      expect(settings.claudeManagedAccounts).toEqual([])
      expect(settings.codexManagedAccounts).toEqual([])
      expect(settings.activeClaudeManagedAccountId).toBeNull()
      expect(settings.activeCodexManagedAccountId).toBeNull()
      expect(settings.automaticAccountSwitching).toBeFalsy()
      expect(settings.nativeChatAutoContinueAfterUsageLimit).toBe(false)
      expect(settings.claudeOAuthUsageEnabled).toBe(false)
      expect(settings.pausedAccounts).toBeUndefined()
      expect(settings.providerAccountOrder).toEqual({})
    }
    assertLocal(store.getSettings())
    assertLocal(store.updateSettings({ ...retired, theme: 'dark' }))
    await store.flushAsync()
    await closeTestStores()
    const reopened = createStore().getSettings()
    assertLocal(reopened)
    expect(reopened.theme).toBe('dark')
  })

  it('returns exactly the current accounts and appends missing IDs in roster order', () => {
    const roster = [account('a'), account('b'), account('c'), account('d')]
    const result = normalizeProviderAccountOrder(roster, ['d', 'unknown', 'b', 'd'])
    expect(result.map(({ id }) => id)).toEqual(['d', 'b', 'a', 'c'])
    expect(
      normalizeProviderAccountOrder(
        roster,
        result.map(({ id }) => id)
      )
    ).toEqual(result)
  })
})
