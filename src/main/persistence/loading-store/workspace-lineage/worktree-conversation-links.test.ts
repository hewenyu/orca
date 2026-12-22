import { it, expect } from 'vitest'
import { composeWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { hasWorktreeConversationLinks } from '../worktree-metadata/worktree-host-meta-projection'

function stub<T>(value: unknown): T {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the projection reads only link metadata and identity aliases.
  return value as T
}

it('respects alias winners without hiding a hostless link on other hosts', () => {
  const linked = { externalConversations: [{}] }
  const alias = composeWorktreeHostIdentity('local', 'workspace')
  const state = {
    worktreeMeta: { workspace: linked },
    worktreeIdentityAliases: { [alias]: ['older', 'newer'] },
    worktreeMetaByIdentity: { older: linked, newer: { lastActivityAt: 10 } }
  }
  expect(hasWorktreeConversationLinks(stub(state), () => new Set(['local']))).toBe(false)
  expect(hasWorktreeConversationLinks(stub(state), () => new Set(['local', 'ssh:18']))).toBe(true)
  state.worktreeIdentityAliases[alias] = ['older']
  expect(
    hasWorktreeConversationLinks(stub({ ...state, worktreeMeta: {} }), () => new Set(['local']))
  ).toBe(true)
})
