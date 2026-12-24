import { agentAccountHomeEnv } from '../../../mcp-servers/agent-account-home-env'
import { hasAgentOwnMcpConfig } from '../../../mcp-servers/agent-own-mcp-server-names'
import { structuredAgentHostLaunchSources } from './structured-agent-launch-support'

export type BotToolsLaunchContext = {
  env: NodeJS.ProcessEnv
  openCodeRelease?: 1 | 2
}

/** Undefined when this host can't resolve the agent's launch. */
export async function structuredAgentAccountLaunchContext(
  agent: string,
  runtime: Parameters<typeof structuredAgentHostLaunchSources>[1]
): Promise<BotToolsLaunchContext | undefined> {
  const release = new AbortController()
  try {
    const sources = await structuredAgentHostLaunchSources(agent, runtime, release.signal)
    const env = agentAccountHomeEnv(agent, sources.accountHome, sources.env)
    return { env }
  } catch {
    return undefined
  } finally {
    release.abort()
  }
}

/** Lazy memoized launch-context resolver for agents whose own MCP config Orca reads. */
export function lazyAgentAccountLaunchContext(
  agent: string,
  runtime: Parameters<typeof structuredAgentHostLaunchSources>[1]
): (() => Promise<BotToolsLaunchContext | undefined>) | undefined {
  if (!hasAgentOwnMcpConfig(agent)) {
    return undefined
  }
  let resolved: Promise<BotToolsLaunchContext | undefined> | undefined
  return () => (resolved ??= structuredAgentAccountLaunchContext(agent, runtime))
}
