import type { Store } from '../../loading-store/store'
import { ensureWslMoveStartupRegisteredInMain } from './wsl-move-main-registration'
import { startWslMoveStartup } from './wsl-move-startup'

export { ensureWslMoveStartupRegisteredInMain }

export function startWslMoveStartupInMain(userDataPath: string, store: Store): Promise<void> {
  return startWslMoveStartup(userDataPath, store)
}
