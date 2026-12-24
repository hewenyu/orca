import { hasInProcessTerminalSessions } from '../../ipc/pty/provider/kill-all'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { hasPlainSshTerminalSessions } from '../../ipc/runtime-environments/disabled-ssh-stub'

/** Whether restarting for an automatic update would terminate live in-process terminals or native chats. */
export function hasAutomaticInstallBlockingWork(): boolean {
  return (
    hasInProcessTerminalSessions() ||
    hasPlainSshTerminalSessions() ||
    (getStructuredAgentSessionHost()?.reads.agentsStoppedByQuit().length ?? 0) > 0
  )
}
