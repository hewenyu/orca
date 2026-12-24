import { ipcMain } from 'electron'
import type { CodexAccountService } from '../../codex-accounts/service'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { broadcastCodexPendingLoginUrl } from './codex-pending-login-url-broadcast'
import { openAccountSignInLink } from './account-sign-in-link-opener'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import {
  aiProviderAccountsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../shared/personal/phase1-surface-policy'

const CODEX_ACCOUNT_IPC_CHANNELS = [
  'codexAccounts:listStalePanes',
  'codexAccounts:listRecordedPaneLanes',
  'codexAccounts:forgetStalePanes',
  'codexAccounts:list',
  'codexAccounts:add',
  'codexAccounts:cancelPendingLogin',
  'codexAccounts:pendingLoginUrl',
  'codexAccounts:reauthenticate',
  'codexAccounts:remove',
  'codexAccounts:rename',
  'codexAccounts:select'
] as const

function disabledAccountError(): Error {
  return Object.assign(new Error(aiProviderAccountsDisabledMessage()), {
    code: PHASE1_STRIPPED_SURFACE_CODE
  })
}

export function registerLazyCodexAccountHandlers(
  codexAccounts: CodexAccountService,
  getSettings?: () => GlobalSettings
): void {
  if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    for (const channel of CODEX_ACCOUNT_IPC_CHANNELS) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => {
        switch (channel) {
          case 'codexAccounts:list':
            return { accounts: [], activeAccountId: null }
          case 'codexAccounts:listStalePanes':
            return []
          case 'codexAccounts:listRecordedPaneLanes':
            return {}
          case 'codexAccounts:pendingLoginUrl':
            return null
          case 'codexAccounts:cancelPendingLogin':
            return false
          case 'codexAccounts:forgetStalePanes':
            return
          default:
            throw disabledAccountError()
        }
      })
    }
    return
  }
  // Settings reads the current link on mount; broadcasts carry later changes.
  codexAccounts.onPendingLoginUrlChanged(broadcastCodexPendingLoginUrl)
  codexAccounts.setWslLoginUrlOpener((url) => openAccountSignInLink('codex', url))

  registerLazyIpcHandleGroup(CODEX_ACCOUNT_IPC_CHANNELS, async (ipc) => {
    const { registerCodexAccountHandlers } = await import('./codex-accounts')
    registerCodexAccountHandlers(codexAccounts, getSettings, ipc, {
      registerStartupListeners: false
    })
  })
}
