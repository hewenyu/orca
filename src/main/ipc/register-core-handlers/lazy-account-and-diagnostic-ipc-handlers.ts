import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'

const DIAGNOSTICS_CHANNELS = [
  'diagnostics:getStatus',
  'diagnostics:collectBundle',
  'diagnostics:uploadBundle',
  'diagnostics:openBundlePreview',
  'diagnostics:discardBundlePreview',
  'diagnostics:deleteBundle'
] as const

const DEVELOPER_PERMISSION_CHANNELS = [
  'developerPermissions:getStatus',
  'developerPermissions:request',
  'developerPermissions:openSettings',
  'developerPermissions:testLocalNetworkConnection'
] as const

const COMPUTER_USE_PERMISSION_CHANNELS = [
  'computerUsePermissions:openSetup',
  'computerUsePermissions:getStatus',
  'computerUsePermissions:reset'
] as const

export function registerLazyDiagnosticIpcHandlers(): void {
  registerLazyIpcHandleGroup(DIAGNOSTICS_CHANNELS, async (ipc) => {
    const { registerDiagnosticsHandlers } = await import('../diagnostics')
    registerDiagnosticsHandlers(ipc)
  })

  registerLazyIpcHandleGroup(['diagnostics:readFrameWindowState'], async (ipc) => {
    const { registerFrameWindowStateHandler } = await import('../frame-window-state')
    registerFrameWindowStateHandler(ipc)
  })

  registerLazyIpcHandleGroup(DEVELOPER_PERMISSION_CHANNELS, async (ipc) => {
    const { registerDeveloperPermissionHandlers } =
      await import('../developer-permissions/developer-permissions')
    registerDeveloperPermissionHandlers(ipc)
  })

  registerLazyIpcHandleGroup(COMPUTER_USE_PERMISSION_CHANNELS, async (ipc) => {
    const { registerComputerUsePermissionHandlers } = await import('../computer-use-permissions')
    registerComputerUsePermissionHandlers(ipc)
  })
}
