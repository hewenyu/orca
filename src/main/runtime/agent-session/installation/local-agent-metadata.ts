import { isLocalAgent } from '../../../../shared/agent-launch/catalog/local-agents'
import { STRUCTURED_AGENT_RUNTIME_METADATA } from './structured-agent-runtime-metadata'

// Discovery and model selection must never probe agents retained only for old history records.
export const LOCAL_AGENT_METADATA = STRUCTURED_AGENT_RUNTIME_METADATA.filter(({ definition }) =>
  isLocalAgent(definition.agent)
)

export function localAgentMetadata(agent: string) {
  return LOCAL_AGENT_METADATA.find(({ definition }) => definition.agent === agent) ?? null
}
