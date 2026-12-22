// A remote WSL selector must never activate this desktop by accident.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HandlerContext } from '../dispatch/dispatch'
import { WORKTREE_ACTIVATE_HANDLERS } from '../workspaces/worktree-activate'

const SELECTOR = 'relayed-wsl:windows:wsl%3AUbuntu'
const call = vi.fn()

function context(flags: [string, string][]): HandlerContext {
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these handlers read only these client fields.
    client: {
      environmentSelector: SELECTOR,
      isRemote: true,
      call
    } as unknown as HandlerContext['client'],
    flags: new Map<string, string | boolean>(flags),
    cwd: '/',
    json: false,
    rawArgs: ['orchestration', 'worker-start', '--environment', SELECTOR, '--task', 't']
  }
}

beforeEach(() => {
  call.mockReset()
  vi.stubEnv('ORCA_AGENT_LAUNCH_TOKEN', 'token')
})
afterEach(() => vi.unstubAllEnvs())

describe('a relayed WSL host', () => {
  it('is refused by worktree activate before anything is sent', async () => {
    await expect(
      WORKTREE_ACTIVATE_HANDLERS['worktree activate']!(context([['worktree', 'id:r::/w']]))
    ).rejects.toMatchObject({
      code: 'invalid_argument',
      message: expect.stringMatching(/desktop window/)
    })
    expect(call).not.toHaveBeenCalled()
  })
})
