import { SHARE_BY_ENVELOPE_SESSION } from '../../../../shared/bots/bot-share-rpc-methods'
import { defineMethod } from '../core'
import { CancelParams } from '../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import {
  requireStructuredCleanupHost,
  structuredCallerFor as callerFor
} from './structured-sessions/creation/structured-agent-session-gate'

export const STRUCTURED_AGENT_SESSION_CANCEL_METHOD = defineMethod({
  name: 'agentSession.cancel',
  permission: 'workspace',
  share: SHARE_BY_ENVELOPE_SESSION,
  params: CancelParams,
  handler: async (params, ctx) => requireStructuredCleanupHost(ctx).cancel(callerFor(ctx), params)
})
