import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { useEffect, useMemo } from 'react'
import { searchRuntimeRepoBaseRefDetails } from '@/runtime/source-control/references/runtime-repo-client'
import { RESULT_LIMIT } from '../name-field/smart-workspace-name-field-model'
import { getBranchSearchRequest } from '../../../../../shared/new-workspace/smart-workspace-source-results'
import type { useWorkItemSourceFoundation } from './use-work-item-source-foundation'

export function useSmartWorkspaceSecondarySearches({
  foundation,
  excludedBranchCount = 0,
  skipSearch
}: {
  foundation: ReturnType<typeof useWorkItemSourceFoundation>
  excludedBranchCount?: number
  skipSearch: boolean
}): void {
  const { disabled, selectedRepo, setBranches, setBranchResultsSource, setBranchesLoading } =
    foundation
  const branchSearchRequest = useMemo(
    () =>
      getBranchSearchRequest({
        disabled: disabled || skipSearch,
        branchesEnabled: foundation.branchesEnabled && !foundation.repoBackedSourcesDisabled,
        textOnly: foundation.textOnly,
        mode: foundation.mode,
        selectedRepoId: selectedRepo?.id ?? null,
        query: foundation.debouncedQuery,
        limit: RESULT_LIMIT,
        excludedCount: excludedBranchCount
      }),
    [
      foundation.branchesEnabled,
      foundation.debouncedQuery,
      disabled,
      excludedBranchCount,
      skipSearch,
      foundation.mode,
      foundation.repoBackedSourcesDisabled,
      selectedRepo?.id,
      foundation.textOnly
    ]
  )

  const selectedRepoHostId = selectedRepo ? getRepoExecutionHostId(selectedRepo) : null
  useEffect(() => {
    if (!branchSearchRequest || !selectedRepoHostId) {
      setBranches([])
      setBranchResultsSource(null)
      setBranchesLoading(false)
      return
    }
    let stale = false
    const { repoId, query, limit } = branchSearchRequest
    setBranchesLoading(true)
    void searchRuntimeRepoBaseRefDetails(selectedRepoHostId, repoId, query, limit)
      .then((results) => {
        if (!stale) {
          setBranches(results)
          setBranchResultsSource({ repoId, query })
        }
      })
      .catch(() => {
        if (!stale) {
          setBranches([])
          setBranchResultsSource(null)
        }
      })
      .finally(() => {
        if (!stale) {
          setBranchesLoading(false)
        }
      })
    return () => {
      stale = true
    }
  }, [
    branchSearchRequest,
    selectedRepoHostId,
    setBranches,
    setBranchResultsSource,
    setBranchesLoading
  ])
}
