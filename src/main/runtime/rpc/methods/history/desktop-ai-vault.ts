import { desktop, listen } from '../client-state/personal'
import { handleAiVaultGetFirstUserPrompt } from '../../../../ai-vault/prompts/session-first-user-prompt-handler'
import {
  localAiVaultScanProgress,
  onLocalAiVaultScanProgress,
  onLocalAiVaultScanPartialSessions
} from '../../../../ai-vault/scan-lifecycle/ai-vault-local-scan-progress'
import { listAiVaultSubagentSessions } from '../../../../ipc/ai-vault/ai-vault-subagent-list'

import { defineMethod, defineStreamingMethod } from '../../core'
import { clearSessionSearchIndex } from '../../../../ai-vault-search/session-search-service-registry'
import {
  AiVaultLocalPromptParams,
  AiVaultLocalSubagentsParams,
  AiVaultScanProgressParams
} from '../../../../../shared/rpc-contract/ai-vault/ai-vault-params'
export const DESKTOP_VAULT_METHODS = [
  defineMethod({
    name: 'aiVault.clearSearchIndex',
    permission: 'settings-write',
    share: 'not-shared',
    requires: ['sessionSearch'],
    params: null,
    handler: async (_, ctx) => {
      desktop(ctx)
      await clearSessionSearchIndex(ctx.signal)
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'aiVault.getFirstUserPrompt',
    permission: 'workspace',
    share: 'not-shared',
    params: AiVaultLocalPromptParams,
    handler: (args, ctx) => {
      desktop(ctx)
      return handleAiVaultGetFirstUserPrompt(args)
    }
  }),
  defineMethod({
    name: 'aiVault.listSubagentSessions',
    permission: 'workspace',
    share: 'not-shared',
    params: AiVaultLocalSubagentsParams,
    handler: (args, ctx) => {
      desktop(ctx)
      return listAiVaultSubagentSessions(args)
    }
  }),
  defineStreamingMethod({
    name: 'aiVault.subscribeScanProgress',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, ctx, emit) => {
      desktop(ctx)
      await listen(ctx, () => {
        const progress = onLocalAiVaultScanProgress((update) =>
          emit({ type: 'progress', ...update })
        )
        const partial = onLocalAiVaultScanPartialSessions((update) =>
          emit({ type: 'partial', ...update })
        )
        emit({ type: 'ready' })
        return () => {
          progress()
          partial()
        }
      })
    }
  }),
  defineMethod({
    name: 'aiVault.getScanProgress',
    permission: 'workspace',
    share: 'not-shared',
    params: AiVaultScanProgressParams,
    handler: ({ scanKey }, ctx) => {
      desktop(ctx)
      return localAiVaultScanProgress(scanKey)
    }
  })
]
