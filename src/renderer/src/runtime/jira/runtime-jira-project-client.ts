import { legacyTaskProvider } from '../legacy-task-provider'
import type {
  JiraConnectionStatus,
  JiraProject,
  JiraSiteSelection
} from '../../../../shared/jira/jira-types'
import { abortSignalReason } from '../../../../shared/concurrency/abort-signal-reason'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'

export async function jiraStatusForTarget(
  _target: RuntimeClientTarget,
  leaving?: AbortSignal,
  _fresh = false
): Promise<JiraConnectionStatus> {
  if (leaving?.aborted) {
    throw abortSignalReason(leaving)
  }
  return { connected: false, viewer: null }
}

export async function jiraListProjectsForTarget(
  target: RuntimeClientTarget,
  siteId?: JiraSiteSelection | null
): Promise<JiraProject[]> {
  return target.kind === 'environment'
    ? callRuntimeRpc<JiraProject[]>(target, 'jira.listProjects', siteId ? { siteId } : undefined, {
        timeoutMs: 30_000
      })
    : legacyTaskProvider('jira').listProjects(siteId ? { siteId } : undefined)
}
