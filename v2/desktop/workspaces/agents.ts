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
