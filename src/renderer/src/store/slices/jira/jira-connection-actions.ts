import { shallow } from '@/store/shallow'
import { jiraSelectSite, jiraStatus } from '@/runtime/jira/runtime-jira-client'
import { jiraReadStatus } from '@/runtime/jira/runtime-jira-summary-client'
import { getProviderRuntimeContextKey } from '@/runtime/hosts/observations/provider-runtime-context'
import type { JiraSlice, JiraSliceGet, JiraSliceSet } from './jira-slice-contract'
import {
  beginJiraMutation,
  clearJiraInflightRequests,
  currentJiraMutationGeneration,
  EMPTY_JIRA_READ_CACHES,
  getSelectedJiraSiteId,
  isCurrentJiraMutation,
  isCurrentJiraStatusRead,
  jiraStatusUpdate,
  nextJiraStatusReadGeneration
} from './jira-read-coordination'
import { defaultScopeSource } from '@/runtime/hosts/selection/default-creation-host'

type JiraConnectionActions = Pick<
  JiraSlice,
  'checkJiraConnection' | 'readJiraStatus' | 'selectJiraSite'
>

function hasJiraStatusChanged(
  previous: JiraSlice['jiraStatus'],
  next: JiraSlice['jiraStatus']
): boolean {
  return (
    previous.connected !== next.connected ||
    previous.credentialError !== next.credentialError ||
    previous.credentialProtection !== next.credentialProtection ||
    previous.supportsScopedTokens !== next.supportsScopedTokens ||
    previous.activeSiteId !== next.activeSiteId ||
    !shallow(previous.viewer, next.viewer) ||
    getSelectedJiraSiteId(previous) !== getSelectedJiraSiteId(next) ||
    (previous.sites?.length ?? 0) !== (next.sites?.length ?? 0) ||
    (previous.sites ?? []).some((site, index) => !shallow(site, next.sites?.[index]))
  )
}

export function createJiraConnectionActions(
  set: JiraSliceSet,
  get: JiraSliceGet
): JiraConnectionActions {
  return {
    checkJiraConnection: async () => {
      const contextKey = getProviderRuntimeContextKey(get().settings)
      const statusReadGeneration = nextJiraStatusReadGeneration()
      const mutationGeneration = currentJiraMutationGeneration()
      if (get().jiraStatusContextKey !== contextKey) {
        set({ jiraStatusChecked: false })
      }
      try {
        const status = await jiraStatus(defaultScopeSource(get().settings))
        if (
          mutationGeneration !== currentJiraMutationGeneration() ||
          !isCurrentJiraStatusRead(statusReadGeneration) ||
          getProviderRuntimeContextKey(get().settings) !== contextKey
        ) {
          return
        }
        const previous = get().jiraStatus
        if (get().jiraStatusContextKey !== contextKey || hasJiraStatusChanged(previous, status)) {
          set((state) => jiraStatusUpdate(state, contextKey, status))
        } else if (!get().jiraStatusChecked) {
          set({ jiraStatusChecked: true, jiraStatusContextKey: contextKey })
        }
      } catch {
        if (
          mutationGeneration !== currentJiraMutationGeneration() ||
          !isCurrentJiraStatusRead(statusReadGeneration) ||
          getProviderRuntimeContextKey(get().settings) !== contextKey
        ) {
          return
        }
        if (get().jiraStatusContextKey !== contextKey || get().jiraStatus.connected) {
          set((state) => jiraStatusUpdate(state, contextKey, { connected: false, viewer: null }))
        } else if (!get().jiraStatusChecked) {
          set({ jiraStatusChecked: true, jiraStatusContextKey: contextKey })
        }
      }
    },

    readJiraStatus: async (sourceContext) => jiraReadStatus(sourceContext),

    selectJiraSite: async (siteId) => {
      const requestGeneration = beginJiraMutation()
      const contextKey = getProviderRuntimeContextKey(get().settings)
      const status = await jiraSelectSite(defaultScopeSource(get().settings), siteId)
      if (
        !isCurrentJiraMutation(requestGeneration) ||
        getProviderRuntimeContextKey(get().settings) !== contextKey
      ) {
        return
      }
      clearJiraInflightRequests()
      set((state) => jiraStatusUpdate(state, contextKey, status, EMPTY_JIRA_READ_CACHES))
    }
  }
}
