import type { NewChatTabPerson, TabPerson } from '../../../../../bots/team-share/teammate-rules'
import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { PreparedStructuredAgentSessionCreate } from './structured-agent-session-create'
import type { AgentSessionAttachParams } from '../../../../../native-chat/agent-session-wire/acquisition/structured-agent-session-attach'

export type ChatAuthor = { kind: 'owner' } | { kind: 'teammate'; accountId: string }

type PersonTab = NonNullable<PreparedStructuredAgentSessionCreate['tab']> & { person: TabPerson }

export function withCreateTabPerson(
  runtime: AttachPersonRuntime,
  prepared: PreparedStructuredAgentSessionCreate,
  person: NewChatTabPerson,
  { stampsActsFor, author }: { stampsActsFor?: true; author?: ChatAuthor }
): Omit<PreparedStructuredAgentSessionCreate, 'tab'> & { tab: PersonTab | null } {
  const tab = person === 'no-one' || !prepared.tab ? null : { ...prepared.tab, person }
  const workspaceId = prepared.tab?.workspaceId ?? prepared.attachParams.location.workspaceId
  const attachParams =
    person === 'no-one'
      ? { ...prepared.attachParams, hostTab: false as const }
      : withAttachPerson(runtime, prepared.attachParams, workspaceId, person, stampsActsFor, author)
  return { ...prepared, tab, attachParams }
}

type AttachPersonRuntime = Pick<
  OrcaRuntimeService,
  'teammateChatList' | 'bots' | 'getOrchestrationDb'
>

export function withAttachPerson(
  runtime: AttachPersonRuntime,
  attachParams: AgentSessionAttachParams,
  workspaceId: string,
  person: TabPerson,
  _stampsActsFor: true | undefined,
  _author?: ChatAuthor
): AgentSessionAttachParams {
  return runtime.teammateChatList(person, workspaceId)
    ? { ...attachParams, hostTab: false }
    : attachParams
}
