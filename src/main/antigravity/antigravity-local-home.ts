import { join } from 'node:path'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

export const ANTIGRAVITY_HOST_ACP_MINIMUM_VERSION = '1.5.5'
export const AGY_SKIP_PERMISSIONS_FLAG = '--dangerously-skip-permissions'
export const AGY_HOME_FOLDER = '.gemini'

// Pin the conversation to the user's own CLI store. Authentication stays with agy.
export function antigravityHostAccountHome(homePath: string): AgentSessionAccountHome {
  return { variable: 'GEMINI_HOME', path: join(homePath, AGY_HOME_FOLDER) }
}

export function isAntigravityHostAccountHome(home: AgentSessionAccountHome): boolean {
  return (
    isLegacyAgentSessionAccountHome(home) &&
    home.variable === 'GEMINI_HOME' &&
    home.path.split(/[\\/]+/).findLast(Boolean) === AGY_HOME_FOLDER
  )
}
