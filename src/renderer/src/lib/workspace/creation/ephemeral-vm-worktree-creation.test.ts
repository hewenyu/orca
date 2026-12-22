import { expect, it, vi } from 'vitest'
import type { WorktreeCreationRequest } from './pending-worktree-creation'
import { executeWorktreeCreation } from './worktree-creation-flow-execute'

const { prepare, create, showError } = vi.hoisted(() => ({
  prepare: vi.fn(),
  create: vi.fn(),
  showError: vi.fn()
}))

vi.mock('@/store/index', () => ({
  useAppStore: { getState: () => ({ createWorktree: create }) }
}))
vi.mock('./worktree-creation-hook-preparation', () => ({ prepareWorktreeCreationHooks: prepare }))
vi.mock('./worktree-creation-surface', () => ({ showWorktreeCreationError: showError }))

const stale = [
  { ephemeralVmRecipe: { sourceRepoId: 'sample', recipeId: 'runner', projectId: 'repo:sample' } },
  { ephemeralVmRuntimeId: 'existing' },
  { ephemeralVmRuntimeEnvironmentId: 'paired' },
  { ephemeralVmCheckoutMode: 'provisioned-root' },
  { ephemeralVmExpectedRefHead: 'main' }
] satisfies Partial<WorktreeCreationRequest>[]

it.each(stale)(
  'refuses a saved VM request before running hooks or creating a local checkout (%o)',
  async (legacy) => {
    showError.mockClear()
    await executeWorktreeCreation('pending', {
      repoId: 'sample',
      name: 'feature',
      setupDecision: 'skip',
      hookPreparation: {},
      agent: null,
      pendingFirstAgentMessageRename: false,
      note: '',
      startupPlan: null,
      quickPrompt: '',
      quickTelemetry: null,
      ...legacy
    })
    expect(prepare).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith(
      expect.anything(),
      'pending',
      'terminal',
      expect.objectContaining({ message: expect.stringContaining('local project') })
    )
  }
)
