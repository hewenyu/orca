import type { AgentHookServer } from '../server/agent-hook-server'
import { AGENT_HOOK_INFER_INTERRUPT_METHOD } from '../../../shared/agent-hook-listener/transport/agent-hook-interrupt-reconciliation'

type RemoteInterruptMux = {
  request: (method: string, params: unknown) => Promise<unknown>
  isDisposed: () => boolean
}

export function bindRemoteClaudeInterruptReconciliation(
  server: Pick<AgentHookServer, 'subscribeRemoteInterruptRequests'>,
  mux: RemoteInterruptMux,
  connectionId: string,
  isCurrent: () => boolean
): () => void {
  return server.subscribeRemoteInterruptRequests((command) => {
    if (command.connectionId !== connectionId || !isCurrent() || mux.isDisposed()) {
      return
    }
    void mux.request(AGENT_HOOK_INFER_INTERRUPT_METHOD, command.request).catch((error) => {
      if (isCurrent() && !mux.isDisposed()) {
        console.warn('[agent-hooks] remote interrupt reconciliation failed', error)
      }
    })
  })
}
