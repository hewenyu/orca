import { ORCA_ACP_DIRECT_MCP_AGENT_ENV } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { StructuredAgentLaunchBasis } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import type { McpServer } from '../generated/acp-protocol.generated'
import { deliverHostMcpServersBesideConfig } from '../../mcp-servers/session-host-mcp-delivery'
import type { SessionMcpTools } from '../../mcp-servers/session-mcp-tools'
import { acpMcpServer, withAbsoluteMcpCommands } from './acp-mcp-server'
import { wrapAntigravityAcpMcpServers } from '../../antigravity/antigravity-acp-mcp-servers'
import { mcpServerSetKey } from '../../mcp-servers/mcp-server-set-key'
import { acpSpecRelays } from '../process/acp-relay-work-markers'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { childEnvironmentView } from './acp-structured-launch-skill-roots'

export type AcpLaunchMcpInputs = {
  ownServers: McpServer[]
  ownRead: boolean
  tools: SessionMcpTools
  toolsOff: string | undefined
}

export async function loadAcpLaunchMcpInputs(
  spec: Pick<
    AcpLaunchSpec,
    | 'agent'
    | 'botToolsOff'
    | 'directBridgedMcp'
    | 'ownMcpServers'
    | 'privateTempDirectory'
    | 'signIn'
    | 'launchAccount'
    | 'sharedServer'
  > & { dialect?: Parameters<typeof acpSpecRelays>[0]['dialect'] },
  basis: {
    readOnly: StructuredAgentLaunchBasis['readOnly']
    record: { sessionId: string }
    toolServers: StructuredAgentLaunchBasis['toolServers']
  },
  input: {
    cwd: string
    env: Record<string, string>
    envToDelete: readonly string[]
    inherited: NodeJS.ProcessEnv
    launchedVersion: string | null
  }
): Promise<AcpLaunchMcpInputs> {
  const { cwd, env, envToDelete, inherited, launchedVersion } = input
  // The agent's own servers, which a same-named server from the host's list leaves running.
  const ownServers = basis.readOnly
    ? []
    : ((await spec.ownMcpServers?.({
        cwd,
        env: childEnvironmentView(env, inherited, envToDelete),
        version: launchedVersion
      })) ?? [])
  const tools = await deliverHostMcpServersBesideConfig(basis, spec.agent, {
    env,
    cwd,
    also: ownServers.map((one) => one.name),
    hostOff: !!spec.botToolsOff,
    relays: acpSpecRelays(spec),
    directBridged: spec.directBridgedMcp === true
  })
  // A loader that needs the agent's version reads nothing without it (a kept agent's launch).
  const ownRead = !spec.ownMcpServers || launchedVersion !== null
  return {
    ownServers,
    ownRead,
    tools,
    toolsOff: tools.servers.length > 0 ? spec.botToolsOff : undefined
  }
}

export async function resolveAcpLaunchMcpServers(
  spec: AcpLaunchSpec,
  dataDirectory: string,
  mcp: AcpLaunchMcpInputs,
  env: {
    cwd: string
    env: Record<string, string>
    envToDelete: readonly string[]
    inherited: NodeJS.ProcessEnv
  }
): Promise<{ mcpServers: McpServer[]; orcaMcpServerNames: string[]; toolsKey?: string }> {
  const rawOrca = mcp.toolsOff ? [] : mcp.tools.servers.map(acpMcpServer)
  const orca = await wrapAntigravityAcpMcpServers(spec.agent, rawOrca, dataDirectory, {
    botId: mcp.tools.botId
  })
  const orcaNames = new Set(rawOrca.map((entry) => entry.name))
  const ownKept = mcp.ownServers.filter((one) => !orcaNames.has(one.name))
  const absolute = spec.absoluteMcpCommands
    ? { env: childEnvironmentView(env.env, env.inherited, env.envToDelete), cwd: env.cwd }
    : undefined
  const deliveredOrca = absolute
    ? await withAbsoluteMcpCommands(orca, absolute.env, absolute.cwd)
    : orca
  const deliveredOwn = absolute
    ? await withAbsoluteMcpCommands(ownKept, absolute.env, absolute.cwd)
    : ownKept
  return {
    mcpServers: [...deliveredOrca, ...deliveredOwn],
    orcaMcpServerNames: deliveredOrca.map((server) => server.name),
    ...(mcp.ownRead ? { toolsKey: await mcpServerSetKey(orca) } : {})
  }
}

export function withDirectBridgedMcpEnv(
  spec: Pick<AcpLaunchSpec, 'agent' | 'directBridgedMcp'>,
  env: Record<string, string>
): Record<string, string> {
  return spec.directBridgedMcp ? { ...env, [ORCA_ACP_DIRECT_MCP_AGENT_ENV]: spec.agent } : env
}

export function directBridgedMcpEnvToDelete(
  spec: Pick<AcpLaunchSpec, 'directBridgedMcp'>
): string[] {
  return spec.directBridgedMcp ? [] : [ORCA_ACP_DIRECT_MCP_AGENT_ENV]
}
