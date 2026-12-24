import { ipcMain } from 'electron'
import type { StatsCollector } from '../stats/collector'
import {
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  statsPageDisabledMessage
} from '../../shared/personal/phase1-surface-policy'

export function registerStatsHandlers(stats: StatsCollector): void {
  ipcMain.handle('stats:summary', () => {
    if (!PERSONAL_PHASE1_SURFACES.statsPage) {
      throw Object.assign(new Error(statsPageDisabledMessage()), {
        code: PHASE1_STRIPPED_SURFACE_CODE
      })
    }
    return stats.getSummary()
  })
}
