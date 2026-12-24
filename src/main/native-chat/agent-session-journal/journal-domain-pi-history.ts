import type { JournalSqlScope } from './journal-sql-scope'

export function readJournalDomainPiHistory(
  _scope: JournalSqlScope,
  _lineage: ReadonlySet<string>
): { ownWorkSequence: number; accounted: Set<string> } {
  return { accounted: new Set(), ownWorkSequence: 0 }
}
