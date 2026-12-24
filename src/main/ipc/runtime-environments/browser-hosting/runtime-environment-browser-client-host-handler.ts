import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'
import {
  BrowserClientHostPlacementPreparationRequest,
  type BrowserClientHostViewer,
  type BrowserPageCreationPlacement
} from '../../../../shared/browser/client-hosting/browser-client-host-placement'
import { pairedRuntimeBrowserClientHostViewer } from '../../../browser/client-hosts/lifecycle/paired-runtime-browser-client-host-viewers'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { prepareRuntimeEnvironmentBrowserPlacement } from './runtime-environment-browser-placement'
import { toBrowserClientHostPrepareIpcError } from '../../../../shared/browser/client-hosting/browser-client-host-prepare-error-code'

export function registerRuntimeEnvironmentBrowserClientHostHandler(
  options: {
    getUserDataPath: () => string
    getSettings: () => Pick<GlobalSettings, 'browserClientHostedRemoteEnabled'>
  },
  ipc: IpcHandleRegistrar
): void {
  ipc.handle(
    'runtimeEnvironments:prepareBrowserClientHostPlacement',
    async (_event, input: unknown): Promise<BrowserPageCreationPlacement> => {
      try {
        const args = BrowserClientHostPlacementPreparationRequest.parse(input)
        const enabled = options.getSettings().browserClientHostedRemoteEnabled !== false
        return await prepareRuntimeEnvironmentBrowserPlacement(options.getUserDataPath(), {
          ...args,
          enabled
        })
      } catch (error) {
        throw toBrowserClientHostPrepareIpcError(error)
      }
    }
  )
  ipc.handle(
    'runtimeEnvironments:browserClientHostViewer',
    (_event, environmentId: unknown): BrowserClientHostViewer | null =>
      typeof environmentId === 'string' ? pairedRuntimeBrowserClientHostViewer(environmentId) : null
  )
}
