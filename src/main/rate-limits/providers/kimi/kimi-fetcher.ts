import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { KimiHomeResolution } from '../../service/service-types'

export async function fetchKimiRateLimits(_options?: {
  home?: KimiHomeResolution
  signal?: AbortSignal
}): Promise<ProviderRateLimits> {
  return {
    provider: 'kimi',
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error: 'Kimi is not supported',
    status: 'unavailable'
  }
}
