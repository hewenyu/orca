import type { StateCreator } from 'zustand'
import type { AppState } from '../../types'
import type { StatsSummary } from '../../../../../shared/diagnostics/process-stats-types'

export type StatsSlice = {
  statsSummary: StatsSummary | null
  fetchStatsSummary: () => Promise<void>
}

export const createStatsSlice: StateCreator<AppState, [], [], StatsSlice> = (set) => {
  let generation = 0
  return {
    statsSummary: null,
    fetchStatsSummary: async () => {
      const request = ++generation
      try {
        const statsSummary = await window.api.stats.getSummary()
        if (generation === request) {
          set({ statsSummary })
        }
      } catch (error) {
        console.error('Failed to fetch stats summary:', error)
      }
    }
  }
}
