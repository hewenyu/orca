import { installCodexDetachedPaneRestartExecutor } from '@/components/terminal-pane/account-restart/detached/codex-detached-pane-restart-scheduler'
import { sweepRestoredCodexPanesForStaleAccounts } from '@/lib/agent-session/accounts/codex/codex-stale-pane-sweep'
import { timeRendererStartupStep } from '@/startup/startup-diagnostics'
import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

export function installCodexDetachedPaneRestartExecutorIfEnabled(): (() => void) | undefined {
  return PERSONAL_PHASE1_SURFACES.aiProviderAccounts
    ? installCodexDetachedPaneRestartExecutor()
    : undefined
}

export function fetchOrcaProfilesIfEnabled(fetchOrcaProfiles: () => Promise<void>): void {
  if (PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    void fetchOrcaProfiles()
  }
}

export function fetchStartupBrowserSessionProfilesIfEnabled(
  fetchBrowserSessionProfiles: AppState['fetchBrowserSessionProfiles']
): void {
  if (!PERSONAL_PHASE1_SURFACES.embeddedBrowser) {
    return
  }
  void timeRendererStartupStep('fetch-browser-session-profiles', () =>
    fetchBrowserSessionProfiles()
  ).catch(() => {})
  void fetchBrowserSessionProfiles(LOCAL_EXECUTION_HOST_ID)
}

export function sweepRestoredCodexPanesIfEnabled(state: AppState): void {
  if (PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    sweepRestoredCodexPanesForStaleAccounts(state)
  }
}
