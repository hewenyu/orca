import { quotePosixShellUnlessPlain } from '../../../src/shared/shell/launch/shell-argument-quoting'
import {
  isSupportedPersonalTuiAgent,
  type PersonalSupportedTuiAgent
} from '../../../src/shared/personal/phase1-surface-policy'
import { record } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'

export type Agent = PersonalSupportedTuiAgent
export const agentNames = {
  terminal: 'Terminal',
  codex: 'Codex',
  claude: 'Claude',
  antigravity: 'Antigravity'
}
export async function installedAgents(app: Desktop, id?: string): Promise<Agent[]> {
  const result = await app.client.call(
    'preflight.detectAgents',
    id ? { project: { repo: `id:${id}` } } : {}
  )
  const agents = record(result) ? result.agents : result
  return Array.isArray(agents) ? agents.filter(isSupportedPersonalTuiAgent) : []
}

export async function localCommand(app: Desktop, agent: Agent) {
  const reply = await app.client.call('cli.localAgentPaths')
  const entry = record(reply) ? reply[agent] : null
  if (
    !record(entry) ||
    entry.state !== 'found' ||
    typeof entry.executablePath !== 'string' ||
    !entry.executablePath.startsWith('/') ||
    /[\p{Cc}]/u.test(entry.executablePath)
  ) {
    throw new Error(`Install ${agentNames[agent]} locally and refresh the available agents.`)
  }
  return quotePosixShellUnlessPlain(entry.executablePath)
}
