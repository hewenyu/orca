import {
  AddDataAccountParams,
  RemoveDataAccountParams,
  SelectDataAccountParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { dismissAutomaticAccountSwitchCuts } from '../../../../../shared/settings/host-owned-settings'
import { defineMethod, notShared } from '../../core'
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

// OpenCode and Devin saved profiles.
export const DATA_ACCOUNT_METHODS = [
  defineMethod({
    name: 'accounts.listData',
    ...notShared('workspace'),
    params: null,
    handler: async (_, { runtime }) => {
      assertAiProviderAccountsEnabled()
      return runtime.getDataAccountsSnapshot()
    }
  }),
  defineMethod({
    name: 'accounts.addDataFromHome',
    ...notShared('accounts-admin'),
    params: AddDataAccountParams,
    handler: async (params, { runtime, clientKind }) => {
      assertAiProviderAccountsEnabled()
      if (clientKind !== undefined) {
        throw new Error('Adding accounts is only available on the Orca host runtime.')
      }
      return runtime.addDataAccountFromHome(params.provider, params.sourceDataHome, params.label)
    }
  }),
  defineMethod({
    name: 'accounts.selectData',
    ...notShared('accounts-admin'),
    params: SelectDataAccountParams,
    handler: async (params, { runtime }) => {
      assertAiProviderAccountsEnabled()
      const state = await runtime.selectDataAccount(params.provider, params.accountId)
      // A person picked this profile: limits that ended before now no longer switch it.
      const store = runtime.requireStore?.()
      const settings = store?.getSettings()
      if (settings) {
        store?.updateSettings?.(dismissAutomaticAccountSwitchCuts(settings, [params.provider]))
      }
      return state
    }
  }),
  defineMethod({
    name: 'accounts.removeData',
    ...notShared('accounts-admin'),
    params: RemoveDataAccountParams,
    handler: async (params, { runtime }) => {
      assertAiProviderAccountsEnabled()
      return runtime.removeDataAccount(params.provider, params.accountId)
    }
  })
]
