import { journalSqlSourceFailure } from '../../agent-session-journal/journal-sql-failure'
import * as journalOpen from '../../agent-session-journal/replay/journal-open-failure'
import { JournalOutcomeDecodeError } from '../../agent-session-journal/writing/journal-write-guards'

export const isPermanentJournalFailure = (error: unknown): boolean =>
  journalSqlSourceFailure(error).sourceContent !== undefined ||
  journalOpen.classifyJournalOpenFailure(error) === 'journalCorrupt' ||
  journalOpen.isJournalWrittenByNewerOrca(error) ||
  error instanceof JournalOutcomeDecodeError

export type RecoveryRetry = { delay: number; due: number }

export function deferRecovery(now: number, retry?: RecoveryRetry): RecoveryRetry {
  const delay = retry ? Math.min(300_000, retry.delay * 2) : 10_000
  return { delay, due: now + delay }
}

/** Sleep until actual pending work is due. An empty queue has no timer. */
export function recoveryAlarm(now: () => number, run: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let next = Infinity
  return (due = Infinity) => {
    if (due === next) {
      return
    }
    clearTimeout(timer)
    next = due
    if (Number.isFinite(due)) {
      timer = setTimeout(
        () => {
          next = Infinity
          run()
        },
        Math.max(0, due - now())
      )
      timer.unref?.()
    }
  }
}
