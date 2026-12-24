import type { Store } from '../persistence/loading-store/store'

export async function hasWslMoveJournalFiles(_userDataPath: string): Promise<boolean> {
  return false
}

export async function hasWslMoveStartupWork(
  _userDataPath: string,
  _store: Store
): Promise<boolean> {
  return false
}

export async function startWslMoveStartupIfNeeded(
  _userDataPath: string,
  _store: Store
): Promise<void> {}
