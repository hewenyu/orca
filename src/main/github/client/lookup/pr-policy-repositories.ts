import type { Repo } from '../../../../shared/repository/repo-types'
import { getStoredRepoExecutionHostId } from '../../../workspaces/execution-host/repo-execution-host'

type RepositorySource = { getRepos: () => readonly Repo[] }
let source: RepositorySource | null = null

export function registerPRPolicyRepositories(store: RepositorySource | null): void {
  source = store
}

// A move between checkouts or hosts invalidates any cached refresh decisions.
export function githubPRPolicyProjects(): { source: object | null; selection: string } {
  return {
    source,
    selection: JSON.stringify(
      source?.getRepos().map((repo) => [repo.id, repo.path, getStoredRepoExecutionHostId(repo)]) ??
        []
    )
  }
}
