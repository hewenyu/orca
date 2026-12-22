import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand'
import type { AppState } from './types'
import { createEditorSlice } from './slices/editor/create-editor-slice'

const chunks = vi.hoisted(() => {
  const calls: string[] = []
  return { fail: true, calls }
})
const loadChunk = <T>(actions: T): T => {
  if (chunks.fail) {
    throw new Error('Failed to fetch dynamically imported module')
  }
  return actions
}

vi.mock('./slices/editor/editor-async-actions', () =>
  loadChunk({
    createEditorAsyncActions: () => ({
      activateMarkdownLink: async () => void chunks.calls.push('editor')
    })
  })
)
describe('deferred best-effort slice actions', () => {
  it('resolve without rejecting when their chunk fails to load, then run once it loads', async () => {
    const store = createStore<AppState>()(
      (...args) =>
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test calls only these slices' deferred actions.
        ({
          ...createEditorSlice(...args)
        }) as AppState
    )
    const open = () =>
      store.getState().activateMarkdownLink('https://example.com', {
        sourceFilePath: '/repo/README.md',
        worktreeId: 'wt',
        worktreeRoot: '/repo'
      })
    await expect(open()).resolves.toBeUndefined()
    expect(chunks.calls).toEqual([])
    chunks.fail = false
    await open()
    expect(chunks.calls).toEqual(['editor'])
  })
})
