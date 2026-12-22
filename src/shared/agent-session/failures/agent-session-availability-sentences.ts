import type { AgentSessionFailureFact } from './agent-session-failure'
import type { AgentSessionFailureSay } from './agent-session-failure-copy'
import type {
  AgentSessionFailureWordsContext,
  AgentSessionFailureSurface
} from './agent-session-failure-words'
import { joinSentences } from '../../text/sentence-joining'

const SENTENCE_END = /[.!?\u3002\uFF01\uFF1F][\p{Pe}\p{Pf}"']*\s*$/u

// The IDE does not manage the credentials used by the local CLI.

function agent(say: AgentSessionFailureSay, { agentName }: AgentSessionFailureWordsContext) {
  return { agent: agentName ?? say('theAgent') }
}

export function notSignedInSentence(
  context: AgentSessionFailureWordsContext,
  fact: AgentSessionFailureFact,
  say: AgentSessionFailureSay,
  surface: AgentSessionFailureSurface = 'row'
): string {
  const copy = say('agentNotSignedIn', agent(say, context))
  const next = context.retryControl
    ? undefined
    : context.command
      ? say('runCommandAgain', { command: context.command })
      : surface === 'rejection' && context.messageSubmitted !== false
        ? say('thenSendAgain')
        : undefined
  const detail = fact.detail?.audience === 'person' ? fact.detail.text : undefined
  const detailSentence =
    detail && next && !SENTENCE_END.test(detail) ? `${detail.trimEnd()}.` : detail
  return joinSentences(
    [copy, detailSentence, next].filter((sentence): sentence is string => sentence !== undefined)
  )
}

/** A command the start was for is still run again once the CLI is installed. */
export function cliMissingSentence(
  context: AgentSessionFailureWordsContext,
  say: AgentSessionFailureSay
): string {
  return joinSentences([
    context.wslDistro
      ? say('cliMissingInWslDistro', { ...agent(say, context), distro: context.wslDistro })
      : say('cliMissing', agent(say, context)),
    ...(context.command && !context.retryControl
      ? [say('runCommandAgain', { command: context.command })]
      : [])
  ])
}
