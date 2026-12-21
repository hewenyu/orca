import type { StateCreator } from 'zustand'
import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { AppState } from '../../types'

export type RateLimitSlice = {
  rateLimits: RateLimitState
}

// Old stats readers can render an empty snapshot without starting an account poller.
export const createRateLimitSlice: StateCreator<AppState, [], [], RateLimitSlice> = () => ({
  rateLimits: createEmptyRateLimitState()
})
