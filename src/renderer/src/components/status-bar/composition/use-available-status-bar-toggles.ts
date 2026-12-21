import { isWebClientLocation } from '../../../app-shell/platform/web-client-location'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { isRuntimeHostContactRevoked } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import {
  isAntigravityStatusBarItemAvailable,
  isStatusBarItemAvailable,
  isZcodeStatusBarItemAvailable
} from './status-bar-agent-gating'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

const AI_PROVIDER_STATUS_BAR_ITEMS: ReadonlySet<StatusBarItem> = new Set([
  'claude',
  'codex',
  'antigravity',
  'gemini',
  'copilot',
  'cursor',
  'opencode-go',
  'minimax',
  'deepseek',
  'mistral-vibe',
  'zcode',
  'grok',
  'kimi',
  'muse'
])

/** Keep CLI toggles visible until detection proves their agent missing; remote hosts have their own PATH. */
export function useAvailableStatusBarToggles<T extends { id: StatusBarItem }>(
  toggles: readonly T[]
): T[] {
  const detectedAgentIds = useAppStoreKey('detectedAgentIds')
  const antigravity = useAppStoreKey('rateLimits', (rateLimits) => rateLimits.antigravity)
  const antigravityTarget = useAppStoreKey(
    'rateLimits',
    (rateLimits) => rateLimits.antigravityTarget
  )
  const hasAntigravityAccounts = useAppStoreKey(
    'rateLimits',
    (rateLimits) => (rateLimits.antigravityAccounts?.length ?? 0) > 0
  )
  const zcodePlanApiKeyConfigured = useAppStoreKey(
    'rateLimits',
    (rateLimits) => rateLimits.zcodePlanApiKeyConfigured
  )
  const webClient = isWebClientLocation()
  const hasRemoteEnvironments = useAppStoreFields(
    ['runtimeEnvironments', 'runtimeStatusByEnvironmentId'],
    (s) =>
      !webClient &&
      (s.runtimeEnvironments ?? []).some(
        (env) => !isRuntimeHostContactRevoked(s.runtimeStatusByEnvironmentId?.get(env.id))
      )
  )
  const effectiveDetectedAgentIds = hasRemoteEnvironments ? null : detectedAgentIds
  return toggles.filter((t) => {
    if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts && AI_PROVIDER_STATUS_BAR_ITEMS.has(t.id)) {
      return false
    }
    if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch && t.id === 'ssh') {
      return false
    }
    if (t.id === 'antigravity') {
      return isAntigravityStatusBarItemAvailable(
        effectiveDetectedAgentIds,
        antigravity,
        antigravityTarget,
        hasAntigravityAccounts
      )
    }
    if (t.id === 'zcode') {
      return isZcodeStatusBarItemAvailable(effectiveDetectedAgentIds, zcodePlanApiKeyConfigured)
    }
    return isStatusBarItemAvailable(t.id, effectiveDetectedAgentIds)
  })
}
