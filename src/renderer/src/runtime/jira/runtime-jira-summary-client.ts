import { legacyTaskProvider } from '../legacy-task-provider'
import type { JiraConnectionStatus, JiraIssue } from '../../../../shared/jira/jira-types'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { rowLessSourceTarget } from '../hosts/selection/default-creation-host'
import type { RowLessSource as RuntimeJiraSettings } from '../hosts/selection/default-creation-host'

export async function jiraReadStatus(
  _settings: RuntimeJiraSettings
): Promise<JiraConnectionStatus> {
  return { connected: false, viewer: null }
}

export async function jiraLookupIssueSummary(
  settings: RuntimeJiraSettings,
  key: string,
  siteId: string,
  signal?: AbortSignal
): Promise<JiraIssue | null> {
  const target = rowLessSourceTarget(settings)
  const args = { key, siteId }
  if (target.kind === 'environment') {
    return callRuntimeRpc<JiraIssue | null>(target, 'jira.lookupIssueSummary', args, {
      timeoutMs: 30_000,
      signal
    })
  }
  if (signal?.aborted) {
    throw createSummaryAbortError()
  }
  const requestId = createBrowserUuid()
  const handleAbort = (): void => {
    void legacyTaskProvider('jira')
      .cancelIssueSummary({ requestId })
      .catch(() => {})
  }
  signal?.addEventListener('abort', handleAbort, { once: true })
  try {
    return await legacyTaskProvider('jira').lookupIssueSummary({ ...args, requestId })
  } finally {
    signal?.removeEventListener('abort', handleAbort)
  }
}

function createSummaryAbortError(): Error {
  const error = new Error('Jira summary lookup aborted')
  error.name = 'AbortError'
  return error
}
