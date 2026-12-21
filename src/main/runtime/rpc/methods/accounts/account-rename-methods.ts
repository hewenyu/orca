import { RenameAccountParams } from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { defineMethod } from '../../core'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import {
  aiProviderAccountsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../../shared/personal/phase1-surface-policy'

function assertAiProviderAccountsEnabled(): void {
  if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    throw new OrchestrationError(
      PHASE1_STRIPPED_SURFACE_CODE,
      aiProviderAccountsDisabledMessage(),
      { effectsApplied: false }
    )
  }
}

// Separate methods so hosts older than account names answer method_not_found, not a wrong write.
export const ACCOUNT_RENAME_METHODS = [
  defineMethod({
    name: 'accounts.renameClaude',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: RenameAccountParams,
    handler: async (params, { runtime }) => {
      assertAiProviderAccountsEnabled()
      return runtime.renameManagedAccount('claude', params.accountId, params.displayName)
    }
  }),
  defineMethod({
    name: 'accounts.renameCodex',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: RenameAccountParams,
    handler: async (params, { runtime }) => {
      assertAiProviderAccountsEnabled()
      return runtime.renameManagedAccount('codex', params.accountId, params.displayName)
    }
  })
]
