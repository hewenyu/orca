import { ipcMain } from 'electron'
import { BROWSER_PASSKEY_REQUEST_LIST_CHANNEL } from '../../../shared/browser/prompts/browser-passkey-request'
import { BROWSER_SIGN_IN_IMPORT_OFFER_LIST_CHANNEL } from '../../../shared/browser/cookies/browser-sign-in-import-offer'

// Existing desktop views query these on startup. Never register a connection or browser action.
export function registerLocalCatalogs(): void {
  for (const channel of [
    'ephemeralVm:listRecipeCatalog',
    'ephemeralVm:listRuntimes',
    'ephemeralVm:listCredentialEnvNames',
    'ephemeralVm:listPendingCheckouts',
    'runtime:getBrowserDrivers',
    'runtime:getBrowserRemoteViewerPages',
    'runtime:getClientHostedBrowserRows',
    'runtimeEnvironments:list',
    'runtimeEnvironments:listPortForwards',
    'legacyRelayBridge:listPanes',
    'runtimeEnvironments:getStatusSnapshots',
    'runtimeEnvironments:listRelayedWslHosts',
    'runtimeEnvironments:listPendingOrcadMigrations',
    'runtimeEnvironments:takeRestoredPortForwardMoves',
    'mobile:consumePendingPairingNotifications',
    'ssh:listTargets',
    'ssh:listPortForwards',
    'ssh:listUnrestoredPortForwards',
    'browser:session:listProfiles',
    'browserExtensions:list',
    BROWSER_PASSKEY_REQUEST_LIST_CHANNEL,
    BROWSER_SIGN_IN_IMPORT_OFFER_LIST_CHANNEL
  ]) {
    ipcMain.handle(channel, () => [])
  }
  ipcMain.handle('ephemeralVm:publishPendingCheckouts', () => undefined)
  ipcMain.handle('ephemeralVm:listRecipes', () => ({
    status: 'ok',
    repoPath: null,
    recipes: [],
    diagnostics: []
  }))
  ipcMain.handle('mobile:consumePendingUnpairedDeviceAuthFailure', () => false)
  ipcMain.handle('mobile:listDevices', () => ({ devices: [] }))
  ipcMain.handle('mobile:listRuntimeAccessGrants', () => ({ grants: [] }))
  ipcMain.handle('ssh:importConfig', () => ({ targets: [], repoReadoptions: [] }))
  ipcMain.handle('ssh:listRemovedTargetLabels', () => ({}))
  ipcMain.handle('browser:session:getDefaultProfile', () => null)
  ipcMain.handle('browser:session:clientRouteImportSources', () => ({}))
}
