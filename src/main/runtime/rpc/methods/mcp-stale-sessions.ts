import { McpServerSessions } from '../../../../shared/rpc-contract/mcp-servers-params'
import { defineMethod, notShared } from '../core'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import {
  mcpManagementDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../shared/personal/phase1-surface-policy'

export const MCP_STALE_SESSIONS_METHOD = defineMethod({
  name: 'mcpServers.sessions.stale',
  // Terminals that outlived the host's restart count only once it has taken them back.
  requires: ['unshownPlacement'],
  ...notShared('workspace'),
  params: McpServerSessions,
  handler: (_params, { runtime }) => {
    if (!PERSONAL_PHASE1_SURFACES.mcpManagement) {
      throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, mcpManagementDisabledMessage(), {
        effectsApplied: false
      })
    }
    return runtime.countMcpStaleTerminals()
  }
})
