import type { BrowserWindow } from 'electron'
import type { AccountUsageObservations } from '../../../shared/agent-usage/rate-limits/account-usage-observations'
import { createEmptyRateLimitState } from '../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type {
  AntigravityAccountUsage,
  CodexRateLimitResetOutcome,
  ProviderRateLimits,
  RateLimitRuntimeTarget,
  RateLimitState,
  RuntimeTargetUsageProvider,
  TargetUsageReadProvider
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { AccountUsageUpdate } from '../../../shared/agent-usage/rate-limits/rate-limit-usage-updates'

export const STALE_THRESHOLD_MS = 30 * 60 * 1000

export type GatedUsageProvider = ProviderRateLimits['provider']
export type ProviderUsagePolicy = 'enabled' | 'configured-only' | 'disabled'
export type ProviderUsagePolicyContext = {
  hasPairedViewer: boolean
  nativeChatPreview?: boolean
}
export type AccountStreamUsage = {
  usageRevision: number
  rateLimits: RateLimitState
}

export function withCodexUsageRetry<T>(run: () => Promise<T>): Promise<T> {
  return run()
}

export class RateLimitService {
  private readonly emptyState = createEmptyRateLimitState()
  private readonly emptyObservations: AccountUsageObservations<ProviderRateLimits> = new Map()

  attach(_mainWindow: BrowserWindow, _publish?: (state: RateLimitState) => void): void {}
  start(_options?: { fetchImmediately?: boolean }): void {}
  stop(): void {}
  addUsageViewer(): () => void {
    return () => {}
  }

  async getState(): Promise<RateLimitState> {
    return this.emptyState
  }

  async getStateForAccountStream(): Promise<AccountStreamUsage> {
    return { usageRevision: 0, rateLimits: this.emptyState }
  }

  getUsageReadings(_hostId?: string): unknown[] {
    return []
  }

  getAccountRefreshGenerations(): readonly [number, number] {
    return [0, 0]
  }

  accountUsageDeltasEnabled(): boolean {
    return false
  }

  cachedAccountUsage(
    _provider: 'claude' | 'codex' | 'antigravity',
    _target?: unknown
  ): AccountUsageObservations<ProviderRateLimits> {
    return this.emptyObservations
  }

  cachedAntigravityAccounts(): readonly AntigravityAccountUsage[] {
    return []
  }

  cachedUsageRevision(): number {
    return 0
  }

  usageReading(
    _provider: 'claude' | 'codex' | 'antigravity',
    _account?: unknown
  ): ProviderRateLimits | null {
    return null
  }

  usageReadingAccount(
    _provider: 'claude' | 'codex' | 'antigravity',
    _target?: unknown
  ): { home: string; provenance: string } | null {
    return null
  }

  requestUsageReading(_provider: 'claude' | 'codex' | 'antigravity', _options?: unknown): boolean {
    return false
  }

  bindClaudeRateLimits(..._args: unknown[]): () => void {
    return () => {}
  }

  onUsageRevision(_listener: (revision: number) => void): () => void {
    return () => {}
  }

  onStateChange(_listener: (usage: AccountStreamUsage) => void): () => void {
    return () => {}
  }

  onUsageChange(
    _listener: (
      updates: AccountUsageUpdate[],
      legacy: AccountUsageUpdate[],
      revision: number
    ) => void
  ): () => void {
    return () => {}
  }

  async refresh(_displayed?: readonly RuntimeTargetUsageProvider[]): Promise<RateLimitState> {
    return this.emptyState
  }

  async refreshIfStale(): Promise<void> {}
  async refreshOnOwnerReturn(): Promise<void> {}
  async refreshCodexForTarget(_target?: unknown, _force?: boolean): Promise<RateLimitState> {
    return this.emptyState
  }

  async refreshCodexForUser(_target?: unknown): Promise<RateLimitState> {
    return this.emptyState
  }

  async refreshClaudeForTarget(_target?: unknown, _force?: boolean): Promise<RateLimitState> {
    return this.emptyState
  }

  async refreshForClaudeAccountChange(
    _outgoingAccountId?: string | null,
    _target?: unknown,
    _options?: { skipFetch?: boolean }
  ): Promise<RateLimitState> {
    return this.emptyState
  }

  async refreshForCodexAccountChange(
    _outgoingAccountId?: string | null,
    _target?: unknown,
    _options?: { skipFetch?: boolean }
  ): Promise<RateLimitState> {
    return this.emptyState
  }

  async refreshForAntigravityAccountChange(
    _target?: unknown,
    _options?: { awaitFetch?: boolean; outgoingAccountId?: string | null }
  ): Promise<RateLimitState> {
    return this.emptyState
  }

  async fetchInactiveClaudeAccountsOnOpen(
    _nativeChatPreview?: boolean,
    _force?: boolean
  ): Promise<void> {}
  async fetchInactiveCodexAccountsOnOpen(_force?: boolean): Promise<void> {}
  async fetchInactiveAntigravityAccountsOnOpen(_force?: boolean): Promise<void> {}
  async syncAntigravityAccountsSnapshot(_target?: unknown, _options?: unknown): Promise<void> {}
  updateAntigravityAccountDisplayName(..._args: unknown[]): void {}

  async consumeCodexRateLimitResetCredit(
    _options?: unknown,
    _target?: unknown
  ): Promise<{ outcome: CodexRateLimitResetOutcome; state: RateLimitState }> {
    return { outcome: 'noCredit', state: this.emptyState }
  }

  async useClaudeResetGrant(_request?: unknown): Promise<{
    outcome: 'failed'
    state: RateLimitState
  }> {
    return { outcome: 'failed', state: this.emptyState }
  }

  async refreshGrok(): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshKimi(): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshCursor(_options?: { desktopPrompt?: boolean }): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshCopilot(): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshOpenCodeGo(): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshZcode(): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshDeepSeek(): Promise<RateLimitState> {
    return this.emptyState
  }
  async refreshAntigravity(_options?: { allowDisabled?: boolean }): Promise<RateLimitState> {
    return this.emptyState
  }

  async readUsageForRuntimeTarget(
    _target: RateLimitRuntimeTarget,
    _providers: TargetUsageReadProvider[],
    _selectedAccounts?: () => { claude?: string | null; codex?: string | null },
    _explicit?: boolean
  ): Promise<Partial<Record<TargetUsageReadProvider, ProviderRateLimits | null>>> {
    return {}
  }

  async readAntigravityUsageForTarget(
    _target: RateLimitRuntimeTarget,
    _explicit?: boolean
  ): Promise<{ reading: ProviderRateLimits | null; accounts: unknown[] }> {
    return { reading: null, accounts: [] }
  }

  deleteAccountReadings(_provider: string, _accountId: string): void {}
  evictInactiveClaudeCache(_accountId?: string): void {}
  evictInactiveCodexCache(_accountId?: string): void {}
  reconcileProviderUsage(): void {}
  discardClaudeOAuthUsage(): void {}
  ingestLiveClaudeRateLimits(_event: unknown): void {}
  invalidateOpenCodeGoCredentialState(): void {}
  invalidateMiniMaxCredentialState(): void {}
  invalidateZcodeCredentialState(): void {}
  setProviderUsagePolicyResolver(
    _resolver:
      | ((provider: GatedUsageProvider, context: ProviderUsagePolicyContext) => ProviderUsagePolicy)
      | null
  ): void {}
  setLiveUsageAccountResolver(_resolver: unknown): void {}
  setAccountUsageDeltasEnabled(_resolver: unknown): void {}
  followAntigravityChatBilling(_read: unknown, _subscribe: unknown): void {}
  setCodexHomePathResolver(_resolver: unknown): void {}
  setCodexFetchTarget(_target?: unknown): void {}
  setAntigravityFetchTarget(_target?: unknown): void {}
  setAntigravityAccountUsageRecorder(_recorder: unknown): void {}
  setClaudeFetchTarget(_target?: unknown): void {}
  setClaudeAuthPreparationResolver(_resolver: unknown): void {}
  setSelectedHostClaudeAccountIdResolver(_resolver: unknown): void {}
  setGeminiCliOAuthEnabledResolver(_resolver: unknown): void {}
  setClaudeOAuthUsageEnabledResolver(_resolver: unknown): void {}
  setNetworkProxySettingsResolver(_resolver: unknown): void {}
  setInactiveClaudeAccountsResolver(_resolver: unknown): void {}
  setInactiveCodexAccountsResolver(_resolver: unknown): void {}
  setOpenCodeGoConfigResolver(_resolver: unknown, _apiKeyResolver?: unknown): void {}
  setMiniMaxConfigResolver(_resolver: unknown): void {}
  setZcodePlanConfigResolver(_resolver: unknown): void {}
  setDeepSeekConfigResolver(_resolver: unknown): void {}
  setKimiHomeResolver(_resolver: unknown): void {}
  setMuseUsageEnabledResolver(_resolver: unknown): void {}
  setReadingsStore(_store: unknown): void {}
  recordAccountUsage(_provider: string, _reading: unknown): void {}
  setClaudeTargetRefreshIncludesInactive(_enabled: boolean): void {}
}
