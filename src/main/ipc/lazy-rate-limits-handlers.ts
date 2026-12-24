import type { RateLimitService } from '../providers/accounts/disabled-rate-limit-service'
import type { CodexAccountService } from '../codex-accounts/service'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'

const RATE_LIMIT_IPC_CHANNELS = [
  'rateLimits:get',
  'rateLimits:getReadings',
  'rateLimits:refresh',
  'rateLimits:refreshOnOwnerReturn',
  'rateLimits:refreshCodexForTarget',
  'rateLimits:consumeCodexResetCredit',
  'rateLimits:useClaudeResetGrant',
  'rateLimits:refreshClaudeForTarget',
  'rateLimits:fetchInactiveClaudeAccounts',
  'rateLimits:fetchInactiveCodexAccounts',
  'rateLimits:fetchInactiveAntigravityAccounts',
  'rateLimits:refreshGrok',
  'rateLimits:refreshKimi',
  'rateLimits:refreshCursor',
  'rateLimits:refreshCopilot',
  'rateLimits:refreshOpenCodeGo',
  'rateLimits:refreshZcode',
  'rateLimits:refreshDeepSeek',
  'rateLimits:refreshAntigravity',
  'rateLimits:readUsageForRuntimeTarget',
  'rateLimits:readAntigravityUsageForTarget'
] as const

export function registerLazyRateLimitHandlers(
  rateLimits: RateLimitService,
  _codexAccounts: CodexAccountService,
  _getSettings: () => GlobalSettings
): void {
  registerLazyIpcHandleGroup(RATE_LIMIT_IPC_CHANNELS, async (ipc) => {
    const emptyState = () => rateLimits.getState()
    ipc.handle('rateLimits:get', emptyState)
    ipc.handle('rateLimits:getReadings', () => [])
    ipc.handle('rateLimits:refresh', emptyState)
    ipc.handle('rateLimits:refreshOnOwnerReturn', () => undefined)
    ipc.handle('rateLimits:refreshCodexForTarget', emptyState)
    ipc.handle('rateLimits:consumeCodexResetCredit', async () => ({
      outcome: 'noCredit' as const,
      state: await emptyState()
    }))
    ipc.handle('rateLimits:useClaudeResetGrant', async () => ({
      outcome: 'failed' as const,
      state: await emptyState()
    }))
    ipc.handle('rateLimits:refreshClaudeForTarget', emptyState)
    ipc.handle('rateLimits:fetchInactiveClaudeAccounts', () => undefined)
    ipc.handle('rateLimits:fetchInactiveCodexAccounts', () => undefined)
    ipc.handle('rateLimits:fetchInactiveAntigravityAccounts', () => undefined)
    ipc.handle('rateLimits:refreshGrok', emptyState)
    ipc.handle('rateLimits:refreshKimi', emptyState)
    ipc.handle('rateLimits:refreshCursor', emptyState)
    ipc.handle('rateLimits:refreshCopilot', emptyState)
    ipc.handle('rateLimits:refreshOpenCodeGo', emptyState)
    ipc.handle('rateLimits:refreshZcode', emptyState)
    ipc.handle('rateLimits:refreshDeepSeek', emptyState)
    ipc.handle('rateLimits:refreshAntigravity', emptyState)
    ipc.handle('rateLimits:readUsageForRuntimeTarget', () => ({}))
    ipc.handle('rateLimits:readAntigravityUsageForTarget', () => ({
      reading: null,
      accounts: []
    }))
  })
}
