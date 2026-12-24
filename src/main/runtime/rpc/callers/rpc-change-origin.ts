import type * as ps from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { StructuredAgentSessionTargetSelection as TargetSel } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { RpcContext } from '../core'
import { getActiveRpcAgentSessionId } from './active-call'
import { isAgentRpcCaller } from './rpc-caller-identity'

export type ChangeOriginContext = Pick<
  RpcContext,
  'caller' | 'pairedDeviceId' | 'plugin' | 'orchestrationCompatibilityEvidence'
> & { runtime?: unknown }

type Opts = { now?: number }

function resolveOrigin(
  ctx: ChangeOriginContext,
  surface: 'composer' | 'settings',
  opts?: Opts
): ps.AgentSessionChangeOrigin {
  const at = opts?.now ?? Date.now()
  if (ctx.plugin !== undefined || !ctx.caller) {
    return { at }
  }
  const via = isAgentRpcCaller(ctx.caller) ? ('cli' as const) : surface
  const dev =
    ctx.pairedDeviceId?.trim() || (ctx.caller.kind === 'paired-device' ? ctx.caller.deviceId : '')
  if (dev || via !== 'cli') {
    return { at, via, ...(dev && { by: { kind: 'device', deviceId: dev } }) }
  }
  const claimed =
    ctx.orchestrationCompatibilityEvidence?.agentSessionId ?? getActiveRpcAgentSessionId()
  const host = getStructuredAgentSessionHost()
  const sid = claimed && host?.deps.store.getRecord(claimed) ? claimed : undefined
  if (!sid) {
    return { at, via }
  }
  return {
    at,
    via,
    by: { kind: 'session', sessionId: sid }
  }
}

export const changeOriginOf = (
  ctx: ChangeOriginContext,
  surface: 'composer' | 'settings',
  opts?: Opts
) => resolveOrigin(ctx, surface, opts)

export const botUpdateChangeOriginOf = (
  ctx: ChangeOriginContext,
  _params: { botToken?: string },
  opts?: Opts
) => resolveOrigin(ctx, 'settings', opts)

export const stripTargetMeta = (t: TargetSel): TargetSel => ({
  agent: t.agent,
  ...(t.options && { options: t.options }),
  ...(t.permissionMode && { permissionMode: t.permissionMode })
})
