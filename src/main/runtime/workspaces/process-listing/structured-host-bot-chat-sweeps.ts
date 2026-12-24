import type { RuntimeStructuredAgentSessionHostBootstrapContext } from '../../agent-session/installation/runtime-structured-agent-session-bootstrap'
import type { OrcaRuntimeService } from '../../orca-runtime'

export function structuredHostBotChatSweeps(
  _runtime: OrcaRuntimeService
): Pick<
  RuntimeStructuredAgentSessionHostBootstrapContext,
  'closeFinishedBotChatsOnStart' | 'onIdleSweepTick'
> {
  return {
    closeFinishedBotChatsOnStart: () => {},
    onIdleSweepTick: async () => {}
  }
}
