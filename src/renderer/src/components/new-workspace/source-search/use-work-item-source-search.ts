import { resolveWorkItemSourceRow } from './work-item-source-selection'
import { useCallback, useMemo } from 'react'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { isBlockingJiraUrlIntent } from '../../../../../shared/new-workspace/smart-workspace-source-results'
import { isSmartWorkspaceSourceQueryWithinLimit } from '../../../../../shared/new-workspace/smart-workspace-source-query'
import { parseBoundedSmartWorkspaceLinearIssueUrlIntent } from '../../../../../shared/new-workspace/smart-workspace-linear-intent'
import {
  EMPTY_REPO_SEARCH_REPOS,
  type NormalizedWorkItemSourceSearchProps,
  type WorkItemSourceSearchProps
} from '../name-field/smart-workspace-name-field-model'
import { useWorkItemSourceFoundation } from './use-work-item-source-foundation'
import { useSmartWorkspaceGithubSearch } from './use-smart-workspace-github-search'
import { useSmartWorkspaceGitlabSearch } from './use-smart-workspace-gitlab-search'
import { useWorkItemSourcePresentation } from './use-work-item-source-presentation'
import { useSmartWorkspaceSecondarySearches } from './use-smart-workspace-secondary-searches'

export function useWorkItemSourceSearch({
  disabled = false,
  textOnly = false,
  branchesEnabled = true,
  repoBackedSourcesDisabled = false,
  repoBackedSearchRepos = EMPTY_REPO_SEARCH_REPOS,
  crossRepoSwitchTarget = 'project',
  ...props
}: WorkItemSourceSearchProps) {
  // Why: translate()-based options must refresh on language changes without remounting.
  useUiLanguageRevision()
  const normalizedProps: NormalizedWorkItemSourceSearchProps = {
    ...props,
    disabled,
    textOnly,
    branchesEnabled,
    repoBackedSourcesDisabled,
    repoBackedSearchRepos,
    crossRepoSwitchTarget
  }
  const foundation = useWorkItemSourceFoundation(normalizedProps)
  const repoWorktrees = useAppStoreEntry('worktreesByRepo', foundation.selectedRepo?.id ?? null)
  const detectedRepoWorktrees = useAppStoreEntry(
    'detectedWorktreesByRepo',
    foundation.selectedRepo?.id ?? null
  )
  const excludedBranchNames = useMemo(() => {
    const names = new Set<string>()
    for (const worktree of repoWorktrees ?? []) {
      const branch = worktree.branch.replace(/^refs\/heads\//, '')
      if (branch) {
        names.add(branch)
      }
    }
    for (const worktree of detectedRepoWorktrees?.worktrees ?? []) {
      const branch = worktree.branch.replace(/^refs\/heads\//, '')
      if (branch) {
        names.add(branch)
      }
    }
    return names
  }, [repoWorktrees, detectedRepoWorktrees])
  // Never forward a pasted private issue URL to a different CLI's text search.
  const otherIssueUrl = (input: string) =>
    isBlockingJiraUrlIntent('smart', input) ||
    parseBoundedSmartWorkspaceLinearIssueUrlIntent(input) !== null
  const skipSearch = otherIssueUrl(foundation.value) || otherIssueUrl(foundation.debouncedQuery)
  const sourceQueryWithinLimit = useMemo(
    () => isSmartWorkspaceSourceQueryWithinLimit(foundation.debouncedQuery),
    [foundation.debouncedQuery]
  )
  const shouldQueryGithub =
    sourceQueryWithinLimit &&
    !repoBackedSourcesDisabled &&
    !skipSearch &&
    !textOnly &&
    foundation.repoBackedSearchTargets.length > 0 &&
    (foundation.mode === 'smart' || foundation.mode === 'github')
  useSmartWorkspaceGithubSearch({
    foundation,
    sourceQueryWithinLimit,
    shouldQueryGithub
  })
  useSmartWorkspaceSecondarySearches({
    foundation,
    excludedBranchCount: excludedBranchNames.size,
    skipSearch
  })
  const shouldQueryGitlab =
    sourceQueryWithinLimit &&
    !repoBackedSourcesDisabled &&
    !skipSearch &&
    !textOnly &&
    foundation.gitlabSourceAvailable &&
    foundation.repoBackedSearchTargets.length > 0 &&
    (foundation.mode === 'smart' || foundation.mode === 'gitlab')
  useSmartWorkspaceGitlabSearch({
    foundation,
    sourceQueryWithinLimit,
    shouldQueryGitlab
  })
  const presentation = useWorkItemSourcePresentation(foundation, {
    excludedBranchNames
  })
  const resolveRow = useCallback(
    (row: (typeof presentation.rows)[number]) =>
      resolveWorkItemSourceRow(row, {
        github: foundation.githubSourceContext,
        gitlab: foundation.gitlabSourceContext ?? null
      }),
    [foundation.githubSourceContext, foundation.gitlabSourceContext]
  )
  return {
    ...foundation,
    ...presentation,
    resolveRow
  }
}

export type WorkItemSourceSearch = ReturnType<typeof useWorkItemSourceSearch>
