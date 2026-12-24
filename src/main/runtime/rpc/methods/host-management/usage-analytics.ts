import { defineMethod } from '../../core'
import { UsageCallParams } from '../../../../../shared/backend/backend-service-contract'
import { invokeHostUsageAnalytics } from '../../../../usage/host-usage-analytics'
import {
  PERSONAL_PHASE1_SURFACES,
  statsPageDisabledMessage
} from '../../../../../shared/personal/phase1-surface-policy'
import { disableRpcMethods, throwPhase1SurfaceDisabled } from '../phase1-disabled-rpc-methods'

// The host that holds the agent transcripts computes their usage; clients only read it.
const RAW_USAGE_ANALYTICS_METHODS = [
  defineMethod({
    name: 'usage.call',
    permission: 'workspace',
    share: 'not-shared',
    params: UsageCallParams,
    handler: async (params) => {
      if (!PERSONAL_PHASE1_SURFACES.statsPage) {
        throwPhase1SurfaceDisabled(statsPageDisabledMessage())
      }
      return invokeHostUsageAnalytics(params)
    }
  })
]

export const USAGE_ANALYTICS_METHODS = PERSONAL_PHASE1_SURFACES.statsPage
  ? RAW_USAGE_ANALYTICS_METHODS
  : disableRpcMethods(RAW_USAGE_ANALYTICS_METHODS, statsPageDisabledMessage())
