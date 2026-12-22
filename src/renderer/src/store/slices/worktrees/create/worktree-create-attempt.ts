import { localWorkspaceRequiredError } from '@/lib/workspace/creation/workspace-create-error-format'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ClientWorktreeCreateSettings } from './client-worktree-create-settings'
import { createWorktreeOnRuntimeHost } from './host-planned-agent-launch'
import { isRuntimeLineageParentMissingError } from '../listing/runtime-worktree-rpc-errors'
import {
  buildLocalWorktreeCreateArgs,
  type CreatedWorktreeResult,
  type WorktreeCreateAttempt,
  type WorktreeCreateRequest
} from './worktree-create-payload'
import { withoutRefusedInferredParent } from './worktree-create-cross-store-parent'
import type { CreateAttemptOutcome } from './worktree-create-parent-pick'

/** One create on its host; a refused inferred parent retries unnested, a missing one drops the parent. */
export async function runCreateAttempt(
  request: WorktreeCreateRequest,
  attempt: WorktreeCreateAttempt,
  target: RuntimeClientTarget,
  clientCreateSettings: ClientWorktreeCreateSettings = {}
): Promise<CreateAttemptOutcome> {
  if (request.options?.provisionedRoot) {
    throw localWorkspaceRequiredError()
  }
  const create = async (
    parentWorkspace: WorktreeCreateAttempt['parentWorkspace']
  ): Promise<CreatedWorktreeResult> =>
    target.kind === 'local'
      ? // Why local can still reject on the parent: paired web clients route this API to their host.
        await window.api.worktrees.create(
          buildLocalWorktreeCreateArgs(request, { ...attempt, parentWorkspace })
        )
      : await createWorktreeOnRuntimeHost(
          target.environmentId,
          request,
          { ...attempt, parentWorkspace },
          clientCreateSettings
        )
  try {
    return { result: await create(attempt.parentWorkspace), droppedParent: false }
  } catch (error) {
    const unnested = withoutRefusedInferredParent(attempt, error)
    if (unnested) {
      return await runCreateAttempt(request, unnested, target, clientCreateSettings)
    }
    if (!attempt.parentWorkspace || !isRuntimeLineageParentMissingError(error)) {
      throw error
    }
    return { result: await create(undefined), droppedParent: true }
  }
}
