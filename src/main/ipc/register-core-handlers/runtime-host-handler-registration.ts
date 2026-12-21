import { app, ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import { invalidateRuntimeEnvironmentTransport } from '../runtime-environments/runtime-environments'
import { desktopChatCreationHistory } from '../../runtime/client/navigation/desktop-chat-creation-history'
import { canCreateWslHostService } from '../wsl/wsl-host-service-availability'

export async function registerRuntimeHostHandlers(
  store: Store,
  hostInitialization?: Promise<void>
): Promise<void> {
  ipcMain.handle('runtimeEnvironments:desktopCreatedChatIds', () =>
    desktopChatCreationHistory(app.getPath('userData')).sessionIds()
  )
  if (process.platform === 'win32' || canCreateWslHostService()) {
    await import('../wsl/wsl-host-handlers').then(({ registerWslHostHandlers }) =>
      registerWslHostHandlers({
        store,
        hostInitialization,
        getUserDataPath: () => app.getPath('userData'),
        invalidateTransport: invalidateRuntimeEnvironmentTransport
      })
    )
  }
}
