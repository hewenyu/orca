import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionResetResult,
  ComputerUsePermissionSetupResult,
  ComputerUsePermissionStatusResult
} from '../../shared/computer/computer-use-permissions-types'
import { computerUsePermissionStatusGate } from '../computer/macos-permissions/macos-computer-use-permission-status-gate'
import { mainI18n } from '../i18n/main-i18n'
import {
  computerUseDisabledMessage,
  PERSONAL_PHASE1_SURFACES
} from '../../shared/personal/phase1-surface-policy'

export function registerComputerUsePermissionHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  if (!PERSONAL_PHASE1_SURFACES.computerUse) {
    ipc.handle(
      'computerUsePermissions:openSetup',
      async (
        _event,
        args?: { id?: ComputerUsePermissionId }
      ): Promise<ComputerUsePermissionSetupResult> => ({
        platform: process.platform,
        helperAppPath: null,
        ...(args?.id ? { permissionId: args.id } : {}),
        openedSettings: false,
        launchedHelper: false,
        permissions: [],
        nextStep: computerUseDisabledMessage()
      })
    )
    ipc.handle(
      'computerUsePermissions:getStatus',
      async (): Promise<ComputerUsePermissionStatusResult> => ({
        platform: process.platform,
        helperAppPath: null,
        helperUnavailableReason: computerUseDisabledMessage(),
        permissions: []
      })
    )
    ipc.handle(
      'computerUsePermissions:reset',
      async (): Promise<ComputerUsePermissionResetResult> => ({
        platform: process.platform,
        helperAppPath: null,
        helperUnavailableReason: computerUseDisabledMessage(),
        permissions: [],
        bundleId: null
      })
    )
    return
  }
  ipc.handle(
    'computerUsePermissions:openSetup',
    async (
      _event,
      args?: { id?: ComputerUsePermissionId }
    ): Promise<ComputerUsePermissionSetupResult> => {
      const { openComputerUsePermissions } =
        await import('../computer/macos-permissions/macos-computer-use-permissions')
      return openComputerUsePermissions(args?.id, {
        locale: mainI18n.resolvedLanguage ?? mainI18n.language
      })
    }
  )
  ipc.handle('computerUsePermissions:getStatus', (): Promise<ComputerUsePermissionStatusResult> =>
    computerUsePermissionStatusGate.read()
  )
  ipc.handle(
    'computerUsePermissions:reset',
    async (): Promise<ComputerUsePermissionResetResult> => {
      const { resetComputerUsePermissions } =
        await import('../computer/macos-permissions/macos-computer-use-permissions')
      return resetComputerUsePermissions()
    }
  )
}
