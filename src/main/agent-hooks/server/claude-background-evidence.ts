import type { HookListenerState } from '../../../shared/agent-hook-listener/listener-state'
import type { AgentHookSource } from '../../../shared/agent-hook-listener/transport/agent-hook-relay'
import { isSupportedPersonalTuiAgent } from '../../../shared/personal/phase1-surface-policy'

export function isHookSourceEnabled(source: AgentHookSource): boolean {
  return isSupportedPersonalTuiAgent(source)
}

export function applyClaudeBackgroundEvidence(
  state: HookListenerState,
  paneKey: string,
  runningTasks: readonly string[] | undefined,
  hasActiveCron: boolean
): void {
  if (runningTasks) {
    state.claudeRunningNonAgentTasksByPaneKey.set(paneKey, runningTasks)
  } else {
    state.claudeRunningNonAgentTasksByPaneKey.delete(paneKey)
  }
  if (hasActiveCron) {
    state.claudeActiveSessionCronPaneKeys.add(paneKey)
  } else {
    state.claudeActiveSessionCronPaneKeys.delete(paneKey)
  }
}
