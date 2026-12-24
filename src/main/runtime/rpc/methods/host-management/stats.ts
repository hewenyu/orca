import {
  PERSONAL_PHASE1_SURFACES,
  statsPageDisabledMessage
} from '../../../../../shared/personal/phase1-surface-policy'
import { defineMethod } from '../../core'
import { disableRpcMethods, throwPhase1SurfaceDisabled } from '../phase1-disabled-rpc-methods'

const RAW_STATS_METHODS = [
  defineMethod({
    name: 'stats.summary',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime }) => {
      if (!PERSONAL_PHASE1_SURFACES.statsPage) {
        throwPhase1SurfaceDisabled(statsPageDisabledMessage())
      }
      return runtime.getStatsSummary() ?? {}
    }
  })
]

export const STATS_METHODS = PERSONAL_PHASE1_SURFACES.statsPage
  ? RAW_STATS_METHODS
  : disableRpcMethods(RAW_STATS_METHODS, statsPageDisabledMessage())
