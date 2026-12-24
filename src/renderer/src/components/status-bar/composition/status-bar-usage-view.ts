import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { usageAreaSurface } from '../../../../../shared/agent-usage/display/usage-machine'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { sortUsageRosterProviders } from '../usage/usage-headline-sections'
import {
  isAntigravityStatusBarItemAvailable,
  isStatusBarItemAvailable,
  isZcodeStatusBarItemAvailable
} from './status-bar-agent-gating'
import {
  buildStatusBarUsageSettings,
  getVisibleUsageProvider,
  isAnyUsageProviderFetching,
  isUsageEmptyState
} from './status-bar-provider-visibility'

export type StatusBarUsageView = {
  showClaude: boolean
  showCodex: boolean
  rosterProviders: ProviderRateLimits[]
  usageSurface: ReturnType<typeof usageAreaSurface>
  anyFetching: boolean
}

const DISABLED_USAGE_VIEW: StatusBarUsageView = {
  showClaude: false,
  showCodex: false,
  rosterProviders: [],
  usageSurface: 'empty',
  anyFetching: false
}

export function resolveStatusBarUsageView(args: {
  enabled: boolean
  rateLimits: RateLimitState
  settings: GlobalSettings | null
  remoteOwned: boolean
  isWslOwner: boolean
  detectedAgentIds: TuiAgent[] | null
  statusBarItems: readonly StatusBarItem[]
  pickedHostId: ExecutionHostId | null
}): StatusBarUsageView {
  if (!args.enabled) {
    return DISABLED_USAGE_VIEW
  }
  const { rateLimits, settings, remoteOwned, isWslOwner, detectedAgentIds, statusBarItems } = args
  const usageSettings = buildStatusBarUsageSettings({
    rateLimits,
    settings,
    remoteOwned,
    isWslOwner,
    detectedAgentIds
  })
  const visibleClaude = getVisibleUsageProvider('claude', rateLimits.claude, usageSettings)
  const visibleCodex = getVisibleUsageProvider('codex', rateLimits.codex, usageSettings)
  const visibleGemini = getVisibleUsageProvider('gemini', rateLimits.gemini, usageSettings)
  const visibleKimi = getVisibleUsageProvider('kimi', rateLimits.kimi, usageSettings)
  const visibleAntigravity = getVisibleUsageProvider(
    'antigravity',
    rateLimits.antigravity,
    usageSettings
  )
  const visibleGrok = getVisibleUsageProvider('grok', rateLimits.grok, usageSettings)
  const visibleZcode = getVisibleUsageProvider('zcode', rateLimits.zcode, usageSettings)
  const visibleMuse = getVisibleUsageProvider('muse', rateLimits.muse, usageSettings)
  const showCliProvider = (
    id: 'claude' | 'codex' | 'gemini' | 'kimi' | 'grok' | 'muse',
    visible: ProviderRateLimits | null
  ): boolean =>
    visible !== null &&
    statusBarItems.includes(id) &&
    isStatusBarItemAvailable(id, detectedAgentIds)
  const showClaude = showCliProvider('claude', visibleClaude)
  const showCodex = showCliProvider('codex', visibleCodex)
  const showGemini = showCliProvider('gemini', visibleGemini)
  const showKimi = showCliProvider('kimi', visibleKimi)
  const showAntigravity =
    visibleAntigravity !== null &&
    statusBarItems.includes('antigravity') &&
    isAntigravityStatusBarItemAvailable(
      detectedAgentIds,
      visibleAntigravity,
      rateLimits.antigravityTarget,
      usageSettings.antigravityConfigured
    )
  const showGrok = showCliProvider('grok', visibleGrok)
  const showZcode =
    visibleZcode !== null &&
    statusBarItems.includes('zcode') &&
    isZcodeStatusBarItemAvailable(detectedAgentIds, rateLimits.zcodePlanApiKeyConfigured)
  const showMuse = showCliProvider('muse', visibleMuse)
  const credentialUsage = (
    id: ProviderRateLimits['provider'],
    limits: ProviderRateLimits | null
  ): ProviderRateLimits | null =>
    statusBarItems.includes(id) ? getVisibleUsageProvider(id, limits, usageSettings) : null
  const rosterProviders = sortUsageRosterProviders(
    [
      showClaude ? visibleClaude : null,
      showCodex ? visibleCodex : null,
      showGemini ? visibleGemini : null,
      showAntigravity ? visibleAntigravity : null,
      credentialUsage('opencode-go', rateLimits.opencodeGo),
      showKimi ? visibleKimi : null,
      credentialUsage('minimax', rateLimits.minimax),
      showGrok ? visibleGrok : null,
      credentialUsage('cursor', rateLimits.cursor),
      credentialUsage('copilot', rateLimits.copilot),
      showZcode ? visibleZcode : null,
      showMuse ? visibleMuse : null,
      credentialUsage('deepseek', rateLimits.deepseek),
      credentialUsage('mistral-vibe', rateLimits.mistralVibe)
    ].filter((p): p is ProviderRateLimits => p !== null)
  )
  return {
    showClaude,
    showCodex,
    rosterProviders,
    usageSurface: usageAreaSurface({
      pickedMachine: args.pickedHostId,
      empty: isUsageEmptyState(rateLimits, usageSettings),
      hasMeters: rosterProviders.length > 0
    }),
    anyFetching: isAnyUsageProviderFetching(rateLimits)
  }
}
