import { ipcMain } from 'electron'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../providers/accounts/disabled-rate-limit-service'
import {
  aiProviderAccountsDisabledMessage,
  computerUseDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  telemetryAndCloudDiagnosticsDisabledMessage
} from '../../../shared/personal/phase1-surface-policy'

function disabledSurfaceError(message: string): Error {
  return Object.assign(new Error(message), { code: PHASE1_STRIPPED_SURFACE_CODE })
}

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

const OPENCODE_GO_CREDENTIALS_CHANNELS = [
  'opencodeGoCredentials:getStatus',
  'opencodeGoCredentials:saveApiKey',
  'opencodeGoCredentials:clearApiKey'
] as const

const MINIMAX_CREDENTIALS_CHANNELS = [
  'minimaxCredentials:getStatus',
  'minimaxCredentials:saveCookie',
  'minimaxCredentials:clearCookie',
  'minimaxCredentials:saveApiKey',
  'minimaxCredentials:clearApiKey'
] as const

const ZCODE_PLAN_CREDENTIALS_CHANNELS = [
  'zcodePlanCredentials:getStatus',
  'zcodePlanCredentials:saveApiKey',
  'zcodePlanCredentials:clearApiKey'
] as const

const DEEPSEEK_CREDENTIALS_CHANNELS = [
  'deepseekCredentials:getStatus',
  'deepseekCredentials:saveApiKey',
  'deepseekCredentials:clearApiKey'
] as const

const GROK_ACCOUNT_CHANNELS = ['grokAccounts:getStatus'] as const

const CURSOR_ACCOUNT_CHANNELS = ['cursorAccounts:getStatus'] as const

const COPILOT_ACCOUNT_CHANNELS = ['copilotAccounts:getStatus'] as const

export function registerLazyAccountAndDiagnosticIpcHandlers(rateLimits: RateLimitService): void {
  if (PERSONAL_PHASE1_SURFACES.telemetryAndCloudDiagnostics) {
    registerLazyIpcHandleGroup(DIAGNOSTICS_CHANNELS, async (ipc) => {
      const { registerDiagnosticsHandlers } = await import('../diagnostics')
      registerDiagnosticsHandlers(ipc)
    })
  } else {
    for (const channel of DIAGNOSTICS_CHANNELS) {
      ipcMain.handle(channel, () => {
        if (channel === 'diagnostics:getStatus') {
          return {
            localFileEnabled: false,
            bundleEnabled: false,
            traceFilePath: '',
            traceFamilySize: 0,
            disabledReason: 'orca_diagnostics_disabled'
          }
        }
        throw disabledSurfaceError(telemetryAndCloudDiagnosticsDisabledMessage())
      })
    }
  }

  registerLazyIpcHandleGroup(['diagnostics:readFrameWindowState'], async (ipc) => {
    const { registerFrameWindowStateHandler } = await import('../frame-window-state')
    registerFrameWindowStateHandler(ipc)
  })

  registerLazyIpcHandleGroup(DEVELOPER_PERMISSION_CHANNELS, async (ipc) => {
    const { registerDeveloperPermissionHandlers } =
      await import('../developer-permissions/developer-permissions')
    registerDeveloperPermissionHandlers(ipc)
  })

  if (PERSONAL_PHASE1_SURFACES.computerUse) {
    registerLazyIpcHandleGroup(COMPUTER_USE_PERMISSION_CHANNELS, async (ipc) => {
      const { registerComputerUsePermissionHandlers } = await import('../computer-use-permissions')
      registerComputerUsePermissionHandlers(ipc)
    })
  } else {
    ipcMain.handle('computerUsePermissions:openSetup', (_event, args?: { id?: string }) => ({
      platform: process.platform,
      helperAppPath: null,
      ...(args?.id ? { permissionId: args.id } : {}),
      openedSettings: false,
      launchedHelper: false,
      permissions: [],
      nextStep: computerUseDisabledMessage()
    }))
    ipcMain.handle('computerUsePermissions:getStatus', () => ({
      platform: process.platform,
      helperAppPath: null,
      helperUnavailableReason: computerUseDisabledMessage(),
      permissions: []
    }))
    ipcMain.handle('computerUsePermissions:reset', () => ({
      platform: process.platform,
      helperAppPath: null,
      helperUnavailableReason: computerUseDisabledMessage(),
      permissions: [],
      bundleId: null
    }))
  }

  if (PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    registerLazyIpcHandleGroup(OPENCODE_GO_CREDENTIALS_CHANNELS, async (ipc) => {
      const { registerOpenCodeGoCredentialsHandlers } =
        await import('../accounts/opencode-go-credentials')
      registerOpenCodeGoCredentialsHandlers(rateLimits, ipc)
    })

    registerLazyIpcHandleGroup(MINIMAX_CREDENTIALS_CHANNELS, async (ipc) => {
      const { registerMiniMaxCredentialsHandlers } = await import('../accounts/minimax-credentials')
      registerMiniMaxCredentialsHandlers(rateLimits, ipc)
    })

    registerLazyIpcHandleGroup(ZCODE_PLAN_CREDENTIALS_CHANNELS, async (ipc) => {
      const { registerZcodePlanCredentialsHandlers } =
        await import('../accounts/zcode-plan-credentials')
      registerZcodePlanCredentialsHandlers(rateLimits, ipc)
    })

    registerLazyIpcHandleGroup(DEEPSEEK_CREDENTIALS_CHANNELS, async (ipc) => {
      const { registerDeepSeekCredentialsHandlers } =
        await import('../accounts/deepseek-credentials')
      registerDeepSeekCredentialsHandlers(rateLimits, ipc)
    })

    registerLazyIpcHandleGroup(GROK_ACCOUNT_CHANNELS, async (ipc) => {
      const { registerGrokAccountHandlers } = await import('../accounts/grok-accounts')
      registerGrokAccountHandlers(ipc)
    })

    registerLazyIpcHandleGroup(CURSOR_ACCOUNT_CHANNELS, async (ipc) => {
      const { registerCursorAccountHandlers } = await import('../accounts/cursor-accounts')
      registerCursorAccountHandlers(ipc)
    })

    registerLazyIpcHandleGroup(COPILOT_ACCOUNT_CHANNELS, async (ipc) => {
      const { registerCopilotAccountHandlers } = await import('../accounts/copilot-accounts')
      registerCopilotAccountHandlers(ipc)
    })
  } else {
    const disabledAccountChannels = [
      ...OPENCODE_GO_CREDENTIALS_CHANNELS,
      ...MINIMAX_CREDENTIALS_CHANNELS,
      ...ZCODE_PLAN_CREDENTIALS_CHANNELS,
      ...DEEPSEEK_CREDENTIALS_CHANNELS,
      ...GROK_ACCOUNT_CHANNELS,
      ...CURSOR_ACCOUNT_CHANNELS,
      ...COPILOT_ACCOUNT_CHANNELS
    ]
    for (const channel of disabledAccountChannels) {
      ipcMain.handle(channel, () => {
        if (channel.endsWith(':getStatus')) {
          return {
            configured: false,
            apiKeyConfigured: false,
            cookieConfigured: false,
            available: false,
            disabled: true
          }
        }
        throw disabledSurfaceError(aiProviderAccountsDisabledMessage())
      })
    }
  }
}
