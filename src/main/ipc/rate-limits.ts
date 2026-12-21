import { ipcMain } from 'electron'
import type { RateLimitService } from '../rate-limits/service/rate-limit-service'
import type {
  RateLimitRuntimeTarget,
  RateLimitState,
  RuntimeTargetUsageProvider,
  TargetUsageReadProvider,
  UseClaudeResetGrantRequest
} from '../../shared/agent-usage/rate-limits/rate-limit-types'
import { UseClaudeResetGrantParams } from '../../shared/rpc-contract/accounts/accounts-params'
import type { CodexAccountService } from '../codex-accounts/service'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { getSelectedClaudeAccountIdForTarget } from '../claude-accounts/selection/runtime-selection'
import { getSelectedCodexAccountIdForTarget } from '../codex-accounts/account-management/runtime-selection'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import { withCodexUsageRetry } from '../rate-limits/providers/codex/codex-usage-refresh-retry'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'

export async function refreshDesktopUsage(
  rateLimits: RateLimitService,
  displayedAccounts: readonly RuntimeTargetUsageProvider[]
): Promise<RateLimitState> {
  if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    return rateLimits.getState()
  }
  const state = await withCodexUsageRetry(() => rateLimits.refresh(displayedAccounts))
  // Displayed provider rows can have closed submenus. Claude and Codex read saved accounts on open.
  if (
    state.inactiveAntigravityReads?.length ||
    state.antigravityAccounts?.some((account) => !account.active)
  ) {
    void rateLimits.fetchInactiveAntigravityAccountsOnOpen().catch(() => {})
  }
  return state
}

export function registerRateLimitHandlers(
  rateLimits: RateLimitService,
  codexAccounts: CodexAccountService,
  getSettings: () => GlobalSettings,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('rateLimits:get', () => rateLimits.getState())
  ipc.handle('rateLimits:getReadings', (_event, hostId?: string) =>
    rateLimits.getUsageReadings(typeof hostId === 'string' ? hostId : undefined)
  )
  ipc.handle('rateLimits:refresh', (_event, displayedAccounts?: RuntimeTargetUsageProvider[]) =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? refreshDesktopUsage(rateLimits, Array.isArray(displayedAccounts) ? displayedAccounts : [])
      : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshOnOwnerReturn', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts ? rateLimits.refreshOnOwnerReturn() : undefined
  )
  ipc.handle('rateLimits:refreshCodexForTarget', (_event, target: RateLimitRuntimeTarget) =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshCodexForUser(target)
      : rateLimits.getState()
  )
  // Why: managed desktop resets must share the mobile mutation queue and durable ledger.
  ipc.handle('rateLimits:consumeCodexResetCredit', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? codexAccounts.consumeCurrentRateLimitResetCredit()
      : { outcome: 'noCredit' as const, state: rateLimits.getState() }
  )
  ipc.handle('rateLimits:useClaudeResetGrant', (_event, rawRequest: UseClaudeResetGrantRequest) =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.useClaudeResetGrant(UseClaudeResetGrantParams.parse(rawRequest))
      : { outcome: 'failed' as const, state: rateLimits.getState() }
  )
  ipc.handle('rateLimits:refreshClaudeForTarget', (_event, target: RateLimitRuntimeTarget) =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshClaudeForTarget(target, true)
      : rateLimits.getState()
  )
  ipc.handle(
    'rateLimits:fetchInactiveClaudeAccounts',
    (_event, nativeChatPreview?: boolean, force?: boolean) =>
      PERSONAL_PHASE1_SURFACES.aiProviderAccounts
        ? rateLimits.fetchInactiveClaudeAccountsOnOpen(nativeChatPreview === true, force === true)
        : undefined
  )
  ipc.handle('rateLimits:fetchInactiveCodexAccounts', (_event, force?: boolean) =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.fetchInactiveCodexAccountsOnOpen(force === true)
      : undefined
  )
  ipc.handle('rateLimits:fetchInactiveAntigravityAccounts', (_event, force?: boolean) =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.fetchInactiveAntigravityAccountsOnOpen(force === true)
      : undefined
  )
  ipc.handle('rateLimits:refreshGrok', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts ? rateLimits.refreshGrok() : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshKimi', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts ? rateLimits.refreshKimi() : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshCursor', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshCursor({ desktopPrompt: process.platform === 'darwin' })
      : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshCopilot', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshCopilot()
      : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshOpenCodeGo', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshOpenCodeGo()
      : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshZcode', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts ? rateLimits.refreshZcode() : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshDeepSeek', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshDeepSeek()
      : rateLimits.getState()
  )
  ipc.handle('rateLimits:refreshAntigravity', () =>
    PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? rateLimits.refreshAntigravity({ allowDisabled: false })
      : rateLimits.getState()
  )
  // Why: a focused WSL host's distro usage is read without switching the desktop's own target.
  ipc.handle(
    'rateLimits:readUsageForRuntimeTarget',
    (
      _event,
      target: RateLimitRuntimeTarget,
      providers: TargetUsageReadProvider[],
      explicit?: boolean
    ) =>
      PERSONAL_PHASE1_SURFACES.aiProviderAccounts
        ? rateLimits.readUsageForRuntimeTarget(
            target,
            providers,
            () => {
              const settings = getSettings()
              return {
                claude: getSelectedClaudeAccountIdForTarget(settings, target),
                codex: getSelectedCodexAccountIdForTarget(settings, target)
              }
            },
            explicit === true
          )
        : {}
  )
  // Isolated from Claude/Codex so slow WSL agy probes never delay fast OAuth/account reads.
  ipc.handle(
    'rateLimits:readAntigravityUsageForTarget',
    (_event, target: RateLimitRuntimeTarget, explicit?: boolean) =>
      PERSONAL_PHASE1_SURFACES.aiProviderAccounts
        ? rateLimits.readAntigravityUsageForTarget(target, explicit === true)
        : { reading: null, accounts: [] }
  )
}
