import { record } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'
export type Agent = 'codex' | 'claude' | 'agy'
export const agentNames = { terminal: 'Terminal', codex: 'Codex', claude: 'Claude', agy: 'agy' }
export async function installedAgents(app: Desktop, id?: string): Promise<Agent[]> {
  const result = await app.client.call(
    'preflight.detectAgents',
    id ? { project: { repo: `id:${id}` } } : {}
  )
  const agents = record(result) ? result.agents : result
  return Array.isArray(agents)
    ? agents.filter(
        (name): name is Agent => name === 'codex' || name === 'agy' || name === 'claude'
      )
    : []
}
