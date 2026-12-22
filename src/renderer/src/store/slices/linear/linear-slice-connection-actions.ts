import type { LinearSlice, LinearSliceGet, LinearSliceSet } from './linear-slice-contract'
import { linearSelectWorkspace } from '@/runtime/linear/runtime-linear-client'
import {
  beginLinearMutation,
  isCurrentLinearMutation,
  isCurrentLinearStatusRead,
  getLinearStatusReadGeneration
} from './linear-slice-request-state'
import './linear-issue-read'
import { getLinearReadScope, isCurrentLinearRuntimeContext } from './linear-slice-scope'
import { publishLinearAccountStatus } from './linear-slice-status-actions'

export function createLinearConnectionActions(
  set: LinearSliceSet,
  get: LinearSliceGet
): Pick<LinearSlice, 'selectLinearWorkspace'> {
  const begin = () => {
    const scope = getLinearReadScope(get().settings)
    const mutation = beginLinearMutation()
    const generation = getLinearStatusReadGeneration()
    return {
      scope,
      current: () =>
        isCurrentLinearMutation(mutation) &&
        isCurrentLinearStatusRead(generation) &&
        isCurrentLinearRuntimeContext(scope.runtimeContextKey, get().settings)
    }
  }
  return {
    selectLinearWorkspace: async (workspaceId) => {
      const { scope, current } = begin()
      const status = await linearSelectWorkspace(scope.settings, workspaceId)
      if (current()) {
        publishLinearAccountStatus(set, get, scope, status)
      }
    }
  }
}
