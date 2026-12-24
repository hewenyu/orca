import type { TuiAgent } from '../agent-launch/catalog/tui-agent'

export const PERSONAL_FIRST_BATCH_HARNESSES = ['agy', 'claude', 'codex'] as const
export type PersonalHarnessId = (typeof PERSONAL_FIRST_BATCH_HARNESSES)[number]

export type PersonalHarnessMetadata = {
  id: PersonalHarnessId
  displayName: string
  orcaAgentId: Extract<TuiAgent, 'antigravity' | 'claude' | 'codex'>
  cliCommand: string
}

export const PERSONAL_HARNESS_CATALOG: Readonly<
  Record<PersonalHarnessId, PersonalHarnessMetadata>
> = {
  agy: {
    id: 'agy',
    displayName: 'AGY (Antigravity)',
    orcaAgentId: 'antigravity',
    cliCommand: 'agy'
  },
  claude: {
    id: 'claude',
    displayName: 'Claude Code',
    orcaAgentId: 'claude',
    cliCommand: 'claude'
  },
  codex: {
    id: 'codex',
    displayName: 'Codex',
    orcaAgentId: 'codex',
    cliCommand: 'codex'
  }
}

export function toOrcaAgentId(
  harness: PersonalHarnessId
): Extract<TuiAgent, 'antigravity' | 'claude' | 'codex'> {
  return PERSONAL_HARNESS_CATALOG[harness].orcaAgentId
}

export function fromOrcaAgentId(agentId: string): PersonalHarnessId | null {
  if (agentId === 'antigravity' || agentId === 'agy') {
    return 'agy'
  }
  if (agentId === 'claude') {
    return 'claude'
  }
  if (agentId === 'codex') {
    return 'codex'
  }
  return null
}
