import { UseClaudeResetGrantParams } from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { defineMethod, notShared } from '../../core'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import {
  aiProviderAccountsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../../shared/personal/phase1-surface-policy'

export const CLAUDE_RESET_GRANT_METHOD = defineMethod({
  name: 'accounts.useClaudeResetGrant',
  ...notShared('accounts-admin'),
  params: UseClaudeResetGrantParams,
  handler: async (params, { runtime }) => {
    if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
      throw new OrchestrationError(
        PHASE1_STRIPPED_SURFACE_CODE,
        aiProviderAccountsDisabledMessage(),
        { effectsApplied: false }
      )
    }
    return runtime.requireUsageRateLimits().useClaudeResetGrant(params)
  }
})
