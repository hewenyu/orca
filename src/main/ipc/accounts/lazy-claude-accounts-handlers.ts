import { ipcMain } from 'electron'
import type { ClaudeAccountService } from '../../claude-accounts/service'
import { openAccountSignInLink } from './account-sign-in-link-opener'
import type { MoveUnheldClaudeSessions } from './claude-accounts'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import {
  aiProviderAccountsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../shared/personal/phase1-surface-policy'

const CLAUDE_ACCOUNT_IPC_CHANNELS = [
  'claudeAccounts:list',
  'claudeAccounts:add',
  'claudeAccounts:cancelPendingLogin',
  'claudeAccounts:reauthenticate',
  'claudeAccounts:waitForSignInLink',
  'claudeAccounts:remove',
  'claudeAccounts:rename',
  'claudeAccounts:select',
  'claudeAccounts:moveUnheldRunningSessions'
] as const

function disabledAccountError(): Error {
  return Object.assign(new Error(aiProviderAccountsDisabledMessage()), {
    code: PHASE1_STRIPPED_SURFACE_CODE
  })
}

export function registerLazyClaudeAccountHandlers(
  claudeAccounts: ClaudeAccountService,
  moveUnheldSessions: MoveUnheldClaudeSessions
): void {
  if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    for (const channel of CLAUDE_ACCOUNT_IPC_CHANNELS) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => {
        if (channel === 'claudeAccounts:list') {
          return { accounts: [], activeAccountId: null }
        }
        if (channel === 'claudeAccounts:waitForSignInLink') {
          return null
        }
        if (channel === 'claudeAccounts:cancelPendingLogin') {
          return false
        }
        throw disabledAccountError()
      })
    }
    return
  }
  claudeAccounts.setWslSignInLinkOpener((signInLink) => openAccountSignInLink('claude', signInLink))

  registerLazyIpcHandleGroup(CLAUDE_ACCOUNT_IPC_CHANNELS, async (ipc) => {
    const { registerClaudeAccountIpcHandlers } = await import('./claude-accounts')
    registerClaudeAccountIpcHandlers(claudeAccounts, moveUnheldSessions, ipc)
  })
}
