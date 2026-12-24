import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { QuestionNoticeWriter } from '../../../../orchestration/mailbox/questions/question-reconcile'

export async function botQuestionNotices(
  _runtime: OrcaRuntimeService,
  _taker: string,
  _messageIds: readonly string[],
  _readChat?: unknown
): Promise<QuestionNoticeWriter> {
  return () => 'unverified'
}
