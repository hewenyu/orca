import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgentEnabled } from '../../shared/agent-launch/catalog/tui-agent-selection'
import {
  isSupportedPersonalTuiAgent,
  unsupportedPersonalAgentMessage
} from '../../shared/personal/phase1-surface-policy'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'

/** Refuses a new launch of an unsupported or disabled agent, on any surface. */
export function assertTuiAgentLaunchEnabled(
  agent: TuiAgent,
  disabledTuiAgents: Iterable<unknown> | null | undefined
): void {
  if (!isSupportedPersonalTuiAgent(agent)) {
    throw new OrchestrationError('agent_unconfigured', unsupportedPersonalAgentMessage(agent))
  }
  if (!isTuiAgentEnabled(agent, disabledTuiAgents)) {
    throw new OrchestrationError(
      'agent_unconfigured',
      `Agent ${agent} is disabled. Choose an enabled agent.`
    )
  }
}
