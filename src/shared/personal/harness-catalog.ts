import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import { ANTIGRAVITY_SESSION_OPTION_CATALOG } from '../agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import {
  CLAUDE_SESSION_OPTION_CATALOG,
  CODEX_SESSION_OPTION_CATALOG
} from '../agent-session/options/catalog-providers/agent-session-option-catalog-claude-codex'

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

export type SuggestedHarnessModel = {
  id: string
  label: string
  description?: string
  isDefault?: boolean
}

export function getSuggestedModelsForHarness(harness: PersonalHarnessId): SuggestedHarnessModel[] {
  const catalog =
    harness === 'claude'
      ? CLAUDE_SESSION_OPTION_CATALOG
      : harness === 'codex'
        ? CODEX_SESSION_OPTION_CATALOG
        : ANTIGRAVITY_SESSION_OPTION_CATALOG
  return catalog.models.map((model) => ({
    id: model.id,
    label: model.label,
    ...(model.description ? { description: model.description } : {}),
    ...(model.isDefault ? { isDefault: true } : {})
  }))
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
