import { ipcMain } from 'electron'
import type { LinearConnectionStatus } from '../../../shared/linear/workspace-types'
import {
  externalTaskIntegrationsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../shared/personal/phase1-surface-policy'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'

const DISABLED_LINEAR_STATUS: LinearConnectionStatus = {
  connected: false,
  viewer: null,
  workspaces: [],
  activeWorkspaceId: null,
  selectedWorkspaceId: null,
  credentialProtection: null
}

function disabledExternalTaskError(): Error {
  return Object.assign(new Error(externalTaskIntegrationsDisabledMessage()), {
    code: PHASE1_STRIPPED_SURFACE_CODE
  })
}

export const LINEAR_IPC_CHANNELS = [
  'linear:connect',
  'linear:disconnect',
  'linear:selectWorkspace',
  'linear:status',
  'linear:testConnection',
  'linear:searchIssues',
  'linear:listIssues',
  'linear:createIssue',
  'linear:getIssue',
  'linear:updateIssue',
  'linear:addIssueComment',
  'linear:issueComments',
  'linear:listProjects',
  'linear:createProject',
  'linear:getProject',
  'linear:listProjectIssues',
  'linear:listCustomViews',
  'linear:getCustomView',
  'linear:listCustomViewIssues',
  'linear:listCustomViewProjects',
  'linear:listTeams',
  'linear:teamStates',
  'linear:teamLabels',
  'linear:teamMembers'
] as const

export function registerLazyLinearHandlers(): void {
  if (!PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) {
    for (const channel of LINEAR_IPC_CHANNELS) {
      ipcMain.handle(channel, () => {
        if (channel === 'linear:status') {
          return DISABLED_LINEAR_STATUS
        }
        throw disabledExternalTaskError()
      })
    }
    return
  }
  registerLazyIpcHandleGroup(['linear:status'], async (ipc) => {
    const { getStatus } = await import('../../linear/accounts/linear-account-client')
    ipc.handle('linear:status', () => getStatus())
  })
  registerLazyIpcHandleGroup(
    LINEAR_IPC_CHANNELS.filter((channel) => channel !== 'linear:status'),
    async (ipc) => {
      const { registerLinearHandlers } = await import('./register-handlers')
      registerLinearHandlers(ipc)
    }
  )
}
