import type { McpServer } from '../../../../shared/mcp-servers/mcp-servers'
import {
  McpServerAdd,
  McpServerAgentFilesAllow,
  McpServerConnect,
  McpServerDiscover,
  McpServerImport,
  McpServerMove,
  McpServerProblems,
  McpServerProblemsCancel,
  McpServerSessions,
  McpServerSetAgentEnabled,
  McpServerSetSharedProcess,
  McpServerSetWorkspaces,
  McpServerTarget,
  McpServerUpdate,
  McpServersList
} from '../../../../shared/rpc-contract/mcp-servers-params'
import { defineMethod, type RpcContext, notShared } from '../core'
import { MCP_STALE_SESSIONS_METHOD } from './mcp-stale-sessions'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import {
  mcpManagementDisabledMessage,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../shared/personal/phase1-surface-policy'

export async function onHost<T>(
  _context: RpcContext,
  _work: () => Promise<T>,
  _changes: boolean | 'written' = false
): Promise<T> {
  throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, mcpManagementDisabledMessage(), {
    effectsApplied: false
  })
}

export const changed = (server: McpServer) => ({ server })

const disabled = (): Promise<never> => {
  throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, mcpManagementDisabledMessage(), {
    effectsApplied: false
  })
}

export const MCP_SERVER_METHODS = [
  defineMethod({
    name: 'mcpServers.list',
    ...notShared('workspace'),
    params: McpServersList,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.add',
    ...notShared('workspace'),
    params: McpServerAdd,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.details',
    ...notShared('workspace'),
    params: McpServerTarget,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.update',
    ...notShared('workspace'),
    params: McpServerUpdate,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.remove',
    ...notShared('workspace'),
    params: McpServerTarget,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.problems',
    ...notShared('workspace'),
    params: McpServerProblems,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.cancelProblems',
    ...notShared('workspace'),
    params: McpServerProblemsCancel,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.setAgentEnabled',
    ...notShared('workspace'),
    params: McpServerSetAgentEnabled,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.setWorkspaces',
    ...notShared('workspace'),
    params: McpServerSetWorkspaces,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.setSharedProcess',
    ...notShared('workspace'),
    params: McpServerSetSharedProcess,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.discover',
    ...notShared('workspace'),
    params: McpServerDiscover,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.move',
    ...notShared('workspace'),
    params: McpServerMove,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.copy',
    ...notShared('workspace'),
    params: McpServerImport,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.agentFiles.allow',
    ...notShared('workspace'),
    params: McpServerAgentFilesAllow,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.connect',
    ...notShared('workspace'),
    params: McpServerConnect,
    handler: (_params, context) => onHost(context, disabled)
  }),
  MCP_STALE_SESSIONS_METHOD,
  defineMethod({
    name: 'mcpServers.sessions.restart',
    requires: ['unshownPlacement'],
    ...notShared('workspace'),
    params: McpServerSessions,
    handler: (_params, context) => onHost(context, disabled)
  })
]
