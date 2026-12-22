/** Main's on-demand move registration without pulling startup recovery modules. */
import type { Store } from '../../loading-store/store'
import { ensureWslMoveStartupRegistered } from './wsl-move-registration'

export function ensureWslMoveStartupRegisteredInMain(userDataPath: string, store: Store): void {
  ensureWslMoveStartupRegistered(userDataPath, store)
}
