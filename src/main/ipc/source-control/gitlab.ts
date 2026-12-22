import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { Store } from '../../persistence/loading-store/store'
import { getAuthenticatedViewer } from '../../gitlab/requests/gitlab-viewer'
import { getProjectSlug } from '../../gitlab/projects/gitlab-project-slug'
import { listTodos } from '../../gitlab/work-items/work-item-queries'
import { registerGitLabCiJobHandlers } from './gitlab-ci-job-handlers'
import { registerGitLabIssueHandlers } from './gitlab-issue-handlers'
import { registerGitLabMergeRequestMutationHandlers } from './gitlab-merge-request-mutation-handlers'
import { registerGitLabMergeRequestQueryHandlers } from './gitlab-merge-request-query-handlers'

import {
  type GitLabRepoSelectorArgs,
  assertRegisteredRepo,
  hostedReviewOptionArgs,
  readGitLabRepoUnlessWslStopped,
  repoConnectionId
} from './gitlab-repo-access'
import { registerGitLabWorkItemHandlers } from './gitlab-work-item-handlers'

export function registerGitLabHandlers(store: Store, ipc: IpcHandleRegistrar): void {
  ipc.handle('gitlab:viewer', async () => {
    return getAuthenticatedViewer()
  })

  ipc.handle('gitlab:projectSlug', async (_event, args: GitLabRepoSelectorArgs) => {
    const repo = assertRegisteredRepo(args, store)
    return getProjectSlug(repo.path, repoConnectionId(repo), ...hostedReviewOptionArgs(store, repo))
  })

  registerGitLabMergeRequestQueryHandlers(store, ipc)
  registerGitLabIssueHandlers(store, ipc)
  registerGitLabWorkItemHandlers(store, ipc)
  registerGitLabMergeRequestMutationHandlers(store, ipc)
  registerGitLabCiJobHandlers(store, ipc)

  // Todos are user-scoped; repoPath is only the registration guard.
  ipc.handle(
    'gitlab:todos',
    async (_event, args: GitLabRepoSelectorArgs & { wakeWslDistro?: boolean }) => {
      const repo = assertRegisteredRepo(args, store)
      return readGitLabRepoUnlessWslStopped(
        store,
        repo,
        (localGitArgs) => listTodos(repo.path, repoConnectionId(repo), ...localGitArgs),
        args.wakeWslDistro
      )
    }
  )
}
