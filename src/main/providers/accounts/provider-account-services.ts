// Keep Electron imports out: both desktop and orcad bundle these account services.
import { setAntigravityAccountSwitchingEnabled } from '../../antigravity/native-account-host'
import { getClaudeAgentViewService } from '../../claude/agent-view/agent-view-service'
import {
  ensureAgentHookBirthProof,
  pendingAgentHookBirthProof
} from '../../agent-hooks/installation/agent-hook-birth-proof'
import { createAgentViewReconciler } from './provider-agent-view-reconcile'
import type { Store } from '../../persistence/loading-store/store'
import { RateLimitService } from './disabled-rate-limit-service'
import { CodexRuntimeHomeService } from '../../codex-accounts/runtime-home-service'
import { CodexAccountService } from '../../codex-accounts/service'
import { ClaudeRuntimeAuthService } from '../../claude-accounts/runtime-auth-service'
import { ClaudeAccountService } from '../../claude-accounts/service'
import type { ClaudeStatusLineRateLimits } from '../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { AGY_HOST_SELECTION } from '../../antigravity/agy-account-selection'
import {
  installStatusBarUsagePolicySync,
  type ProviderAccountStatusBarVisibilitySource
} from './status-bar-usage-policy-sync'
import { PERSONAL_PHASE1_SURFACES } from '../../../shared/personal/phase1-surface-policy'

export { installStatusBarUsagePolicySync, type ProviderAccountStatusBarVisibilitySource }

export type ProviderAccountServices = {
  rateLimits: RateLimitService
  codexRuntimeHome: CodexRuntimeHomeService
  codexAccounts: CodexAccountService
  claudeRuntimeAuth: ClaudeRuntimeAuthService
  claudeAccounts: ClaudeAccountService
}

export function createProviderAccountServices(
  store: Store,
  options: {
    codexAccountLifecycle?: ConstructorParameters<typeof CodexAccountService>[3]
    setClaudeStatusLineListener: (listener: (event: ClaudeStatusLineRateLimits) => void) => void
    statusBarVisibility?: ProviderAccountStatusBarVisibilitySource
    readingsFilePath?: string
  }
): ProviderAccountServices {
  const agentView = getClaudeAgentViewService()
  const reconcileAgentView = createAgentViewReconciler(store, agentView)
  reconcileAgentView(ensureAgentHookBirthProof(store))
  const rateLimits = new RateLimitService()
  setAntigravityAccountSwitchingEnabled(() => PERSONAL_PHASE1_SURFACES.aiProviderAccounts)
  const codexRuntimeHome = new CodexRuntimeHomeService(store)
  const codexAccounts = new CodexAccountService(store, rateLimits, codexRuntimeHome, {
    ...options.codexAccountLifecycle,
    onAccountReauthenticated: async (account) => {
      try {
        await options.codexAccountLifecycle?.onAccountReauthenticated?.(account)
      } catch (error: unknown) {
        console.warn('[accounts] Codex reauthentication lifecycle hook failed:', error)
      }
      try {
        const [
          { retireCodexAuthForHome },
          { releaseIdleChatsOnOtherAccount },
          { normalizeRuntimePathForComparison }
        ] = await Promise.all([
          import('../../codex/structured/launch/codex-auth-retirement'),
          import('../../native-chat/agent-session-wire/host/structured-agent-session-account-switch'),
          import('../../../shared/file-access/cross-platform-path')
        ])
        retireCodexAuthForHome(account.codexHome, account.accountId)
        const targetHome = normalizeRuntimePathForComparison(account.codexHome)
        await releaseIdleChatsOnOtherAccount(
          getStructuredAgentSessionHost(),
          'codex',
          () => true,
          (homePath) => normalizeRuntimePathForComparison(homePath) === targetHome
        )
      } catch (error: unknown) {
        console.warn('[accounts] Failed to recycle Codex chats after reauthentication:', error)
      }
    }
  })
  const claudeRuntimeAuth = new ClaudeRuntimeAuthService(store)
  const claudeAccounts = new ClaudeAccountService(store, rateLimits, claudeRuntimeAuth)
  claudeAccounts.onSelectionApplied((committed) => {
    void import('../../native-chat/agent-session-wire/host/structured-agent-session-account-switch')
      .then(({ releaseIdleChatsOnOtherAccount }) =>
        releaseIdleChatsOnOtherAccount(getStructuredAgentSessionHost(), 'claude', committed)
      )
      .catch((error: unknown) => {
        console.warn('[accounts] Failed to release idle chats after Claude account switch:', error)
      })
  })
  AGY_HOST_SELECTION.onChanged((committed) => {
    void import('../../native-chat/agent-session-wire/host/structured-agent-session-saved-account-switch')
      .then(({ moveChatsToSelectedAccount }) =>
        moveChatsToSelectedAccount(
          getStructuredAgentSessionHost(),
          'antigravity',
          AGY_HOST_SELECTION,
          committed
        )
      )
      .catch((error: unknown) => {
        console.warn('[accounts] Failed to move chats after Antigravity account switch:', error)
      })
  })
  AGY_HOST_SELECTION.onChatNotMoved((chat) => {
    void import('../../native-chat/agent-session-wire/host/structured-agent-session-saved-account-switch')
      .then(({ noteChatNotMovedToAccount }) =>
        noteChatNotMovedToAccount(getStructuredAgentSessionHost(), {
          ...chat,
          to: AGY_HOST_SELECTION.label(chat.to)
        })
      )
      .catch((error: unknown) => {
        console.warn('[accounts] Failed to note unmoved chat after account switch:', error)
      })
  })
  store.onSettingsChanged((updates, settings) => {
    reconcileAgentView(pendingAgentHookBirthProof(), settings)
    if (
      'agentHookAdmission' in updates ||
      'agentStatusHooksEnabled' in updates ||
      'disabledTuiAgents' in updates
    ) {
      claudeRuntimeAuth.router.resumeDeferredHooks()
    }
  })
  options.setClaudeStatusLineListener((event) => {
    rateLimits.ingestLiveClaudeRateLimits(event)
  })
  installStatusBarUsagePolicySync(store, rateLimits, options.statusBarVisibility)
  return { rateLimits, codexRuntimeHome, codexAccounts, claudeRuntimeAuth, claudeAccounts }
}
