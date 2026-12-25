import { ipcMain, shell } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import { testLocalNetworkConnection } from './local-network-connection-test'
import type {
  DeveloperPermissionId,
  DeveloperPermissionRequestResult,
  DeveloperPermissionState
} from '../../../shared/app-lifecycle/permissions/developer-permissions-types'
import {
  DEVELOPER_PERMISSION_IDS,
  STRIPPED_PERMISSION_IDS,
  unsupportedOffMac,
  requestPermission,
  openPrivacyPane,
  getPermissionState
} from './developer-permission-service'
export function registerDeveloperPermissionHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('developerPermissions:getStatus', async (): Promise<DeveloperPermissionState[]> => {
    return Promise.all(DEVELOPER_PERMISSION_IDS.map(getPermissionState))
  })

  ipc.handle(
    'developerPermissions:request',
    async (
      _event,
      args: { id: DeveloperPermissionId }
    ): Promise<DeveloperPermissionRequestResult> => {
      if (STRIPPED_PERMISSION_IDS.has(args.id)) {
        return {
          id: args.id,
          status: unsupportedOffMac() ?? 'denied',
          openedSystemSettings: false
        }
      }
      if (!DEVELOPER_PERMISSION_IDS.includes(args.id)) {
        return { id: args.id, status: 'unsupported', openedSystemSettings: false }
      }
      return requestPermission(args.id, (url) => shell.openExternal(url))
    }
  )

  ipc.handle(
    'developerPermissions:openSettings',
    async (_event, args: { id: DeveloperPermissionId }): Promise<void> => {
      if (!args || STRIPPED_PERMISSION_IDS.has(args.id)) {
        return
      }
      await openPrivacyPane(args.id, (url) => shell.openExternal(url))
    }
  )

  ipc.handle('developerPermissions:testLocalNetworkConnection', async (_event, args: unknown) =>
    testLocalNetworkConnection(
      args && typeof args === 'object' ? (args as { host?: unknown; port?: unknown }) : {}
    )
  )
}
