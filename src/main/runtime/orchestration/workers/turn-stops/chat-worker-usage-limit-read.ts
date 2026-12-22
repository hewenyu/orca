import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'

/** Legacy worker reports can include a scheduled continuation. */
export type ChatWorkerUsageLimit = {
  /** Orca still continues the chat by itself. */
  continues: boolean
  resetsAt?: number
  /** When it continues; absent while it waits for its account to show room. */
  continuesAt?: number
  /** A person cancelled the automatic continue for this limit. */
  cancelled?: true
}

/** What a report carries of a limit. `stalledSince`: Orca's promised continue never came; when it stopped. */
export type UsageLimitFacts = Partial<ChatWorkerUsageLimit> & {
  stalledSince?: number
  /** When the first escalation said Orca would continue it. */
  promisedAt?: number
  /** When the next reminder is due if Orca's planned continue never comes. */
  remindAt?: number
  /** Orca may still continue it but could not say when. */
  unconfirmed?: true
}

/** Read for the failed turn: a later or other cut never continues it. Null when unreadable. */
export async function readChatWorkerUsageLimit(
  sessionId: string,
  turnItemId: string
): Promise<ChatWorkerUsageLimit | null> {
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return null
  }
  try {
    const cut = await (await host.journalReads(sessionId)).usageLimitCut()
    return cut?.turnItemId === turnItemId
      ? { continues: false, ...(cut.resetsAt == null ? {} : { resetsAt: cut.resetsAt }) }
      : null
  } catch {
    return null
  }
}
