import { defineMethod } from '../../core'
import {
  UsageCredentialApiKeyParams,
  UsageCredentialSessionCookieParams
} from '../../../../../shared/rpc-contract/accounts/usage-credentials-params'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import {
  aiProviderAccountsDisabledMessage,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../../shared/personal/phase1-surface-policy'

function failDroppedUsageCredential(): never {
  throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, aiProviderAccountsDisabledMessage(), {
    effectsApplied: false
  })
}

export const USAGE_CREDENTIAL_METHODS = [
  defineMethod({
    name: 'accounts.minimaxCredentialsStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.minimaxSaveApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialApiKeyParams,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.minimaxClearApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.minimaxSaveSessionCookie',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialSessionCookieParams,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.minimaxClearSessionCookie',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.zcodePlanCredentialsStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.zcodePlanSaveApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialApiKeyParams,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.zcodePlanClearApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.deepseekCredentialsStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.deepseekSaveApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialApiKeyParams,
    handler: async () => failDroppedUsageCredential()
  }),
  defineMethod({
    name: 'accounts.deepseekClearApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async () => failDroppedUsageCredential()
  })
] as const
