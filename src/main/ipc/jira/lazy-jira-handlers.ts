import { ipcMain } from 'electron'
import type { JiraConnectionStatus } from '../../../shared/jira/jira-types'
import {
  externalTaskIntegrationsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../shared/personal/phase1-surface-policy'
import type { Store } from '../../persistence/loading-store/store'
import type { CommitMessageAgentEnvironmentResolvers } from '../../text-generation/execution/commit-message-agent-environment'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'

const DISABLED_JIRA_STATUS: JiraConnectionStatus = {
  connected: false,
  viewer: null,
  sites: [],
  activeSiteId: null,
  selectedSiteId: null,
  credentialProtection: null,
  supportsScopedTokens: true
}

function disabledExternalTaskError(): Error {
  return Object.assign(new Error(externalTaskIntegrationsDisabledMessage()), {
    code: PHASE1_STRIPPED_SURFACE_CODE
  })
}

export const JIRA_IPC_CHANNELS = [
  'jira:connect',
  'jira:disconnect',
  'jira:selectSite',
  'jira:status',
  'jira:readStatus',
  'jira:testConnection',
  'jira:searchIssues',
  'jira:cancelSearchIssues',
  'jira:listIssues',
  'jira:getIssue',
  'jira:lookupIssueSummary',
  'jira:cancelIssueSummary',
  'jira:createIssue',
  'jira:updateIssue',
  'jira:addIssueComment',
  'jira:issueComments',
  'jira:listFavouriteFilters',
  'jira:listTransitions',
  'jira:getProjectStatusOrder',
  'jira:listProjects',
  'jira:listIssueTypes',
  'jira:listCreateFields',
  'jira:listPriorities',
  'jira:listAssignableUsers',
  'jira:listAssignableUsersForProject',
  'jira:searchUsers',
  'jira:generateIssueSummary',
  'jira:cancelGenerateIssueSummary'
] as const

export function registerLazyJiraHandlers(
  store: Pick<Store, 'getSettings'>,
  commitMessageAgentEnv?: CommitMessageAgentEnvironmentResolvers
): void {
  if (!PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) {
    for (const channel of JIRA_IPC_CHANNELS) {
      ipcMain.handle(channel, () => {
        if (channel === 'jira:status' || channel === 'jira:readStatus') {
          return DISABLED_JIRA_STATUS
        }
        throw disabledExternalTaskError()
      })
    }
    return
  }
  registerLazyIpcHandleGroup(['jira:status'], async (ipc) => {
    const { getStatus } = await import('../../jira/client')
    ipc.handle('jira:status', () => getStatus())
  })
  registerLazyIpcHandleGroup(
    JIRA_IPC_CHANNELS.filter((channel) => channel !== 'jira:status'),
    async (ipc) => {
      const [{ registerJiraHandlers }, { registerJiraIssueSummaryGenerationHandlers }] =
        await Promise.all([import('./register-handlers'), import('./issue-summary-generation')])
      registerJiraHandlers(ipc)
      registerJiraIssueSummaryGenerationHandlers(store, commitMessageAgentEnv, ipc)
    }
  )
}
