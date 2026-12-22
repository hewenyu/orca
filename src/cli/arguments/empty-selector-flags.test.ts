import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCA_AGENT_SESSION_ID_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { dispatch } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'
import { REPEATED_FLAG_SEPARATOR } from './args'

// Reject empty selectors before a write can fall back to the caller's project or terminal.
function clientWithSpy() {
  const client = new RuntimeClient('/tmp/orca-unused', 1_000, null, null)
  const call = vi.spyOn(client, 'call').mockImplementation(async () => ({
    id: 'req-1',
    ok: true,
    _meta: { runtimeId: 'rt' },
    result: {}
  }))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  return { client, call }
}

describe('empty selector flags', () => {
  beforeEach(() => vi.stubEnv(ORCA_AGENT_SESSION_ID_ENV, undefined))
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    [
      'emulator tap',
      'device',
      ['emulator', 'tap'],
      [
        ['x', '0.5'],
        ['y', '0.5']
      ]
    ],
    [
      'emulator tap',
      'emulator',
      ['emulator', 'tap'],
      [
        ['x', '0.5'],
        ['y', '0.5']
      ]
    ],
    ['emulator kill', 'device', ['emulator', 'kill'], []],
    ['emulator list', 'worktree', ['emulator', 'list'], []],
    ['emulator attach', 'device', ['emulator', 'attach'], []],
    ['emulator launch', 'activity', ['emulator', 'launch'], [['package', 'com.example.app']]],
    [
      'emulator launch',
      'activity',
      ['emulator', 'launch'],
      [['package', 'com.example.app']],
      '   '
    ],
    ['reference add', 'url', ['reference', 'add'], [['worktree', 'name:api']]],
    [
      'reference add (blank among urls)',
      'url',
      ['reference', 'add'],
      [['worktree', 'name:api']],
      `https://github.com/acme/api/pull/1${REPEATED_FLAG_SEPARATOR}`
    ],
    ['reference remove', 'key', ['reference', 'remove'], [['worktree', 'name:api']]],
    [
      'reference remove (blank among keys)',
      'key',
      ['reference', 'remove'],
      [
        ['worktree', 'name:api'],
        ['url', 'https://github.com/acme/api/pull/1']
      ],
      `key-1${REPEATED_FLAG_SEPARATOR}`
    ],
    [
      'reference add',
      'reference-site',
      ['reference', 'add'],
      [
        ['url', 'PROJ-1'],
        ['worktree', 'name:api']
      ]
    ],
    ['worktree create', 'reference', ['worktree', 'create'], [['name', 'api']]],
    ['worktree create', 'base-branch', ['worktree', 'create'], [['name', 'api']]],
    ['worktree create', 'base-branch', ['worktree', 'create'], [['name', 'api']], '   '],
    [
      'worktree create (blank among references)',
      'reference',
      ['worktree', 'create'],
      [['name', 'api']],
      `https://github.com/acme/api/pull/1${REPEATED_FLAG_SEPARATOR}`
    ],
    ['terminal create', 'command', ['terminal', 'create'], []],
    ['terminal create', 'shell', ['terminal', 'create'], []],
    ['terminal split', 'command', ['terminal', 'split'], []],
    [
      'computer type-text',
      'element-index',
      ['computer', 'type-text'],
      [
        ['app', 'x'],
        ['text', 'hi']
      ]
    ],
    [
      'computer click',
      'window-id',
      ['computer', 'click'],
      [
        ['app', 'x'],
        ['element-index', '1']
      ]
    ],
    [
      'computer wait',
      'window-index',
      ['computer', 'wait'],
      [
        ['app', 'x'],
        ['text', 'hi']
      ]
    ]
  ] as const)('%s rejects a blank --%s', async (_name, flag, path, base, value: string = '') => {
    const { client, call } = clientWithSpy()
    const flags = new Map<string, string | boolean>([...base, [flag, value]])
    await expect(dispatch([...path], { flags, client, cwd: '/tmp', json: true })).rejects.toThrow(
      `Missing value for --${flag}`
    )
    expect(call).not.toHaveBeenCalled()
  })

  it.each([
    'account list',
    'auth login',
    'agent send',
    'orchestration worker-start',
    'bot new-chat',
    'mcp list',
    'browser open',
    'speech openai-key set'
  ])('rejects %s before contacting any runtime', async (command) => {
    const { client, call } = clientWithSpy()
    await expect(
      dispatch(command.split(' '), { flags: new Map(), client, cwd: '/tmp', json: true })
    ).rejects.toThrow('Unknown command')
    expect(call).not.toHaveBeenCalled()
  })
})
