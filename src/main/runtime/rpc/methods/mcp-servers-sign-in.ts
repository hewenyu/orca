import {
  McpServerSignInFinish,
  McpServerSignInFlow,
  McpServerSignInStart,
  McpServerSignInWait,
  McpServerTarget
} from '../../../../shared/rpc-contract/mcp-servers-params'
import { defineMethod } from '../core'
import { onHost } from './mcp-servers'

const disabled = (): Promise<never> => {
  throw new Error('MCP server management is disabled in Sunshine.')
}

export const MCP_SERVER_SIGN_IN_METHODS = [
  defineMethod({
    name: 'mcpServers.signIn.start',
    permission: 'workspace',
    share: 'not-shared',
    params: McpServerSignInStart,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.signOut',
    permission: 'workspace',
    share: 'not-shared',
    params: McpServerTarget,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.signIn.wait',
    permission: 'workspace',
    share: 'not-shared',
    params: McpServerSignInWait,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.signIn.finish',
    permission: 'workspace',
    share: 'not-shared',
    params: McpServerSignInFinish,
    handler: (_params, context) => onHost(context, disabled)
  }),
  defineMethod({
    name: 'mcpServers.signIn.cancel',
    permission: 'workspace',
    share: 'not-shared',
    params: McpServerSignInFlow,
    handler: (_params, context) => onHost(context, disabled)
  })
]
