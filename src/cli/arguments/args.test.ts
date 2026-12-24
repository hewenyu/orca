import { describe, expect, it } from 'vitest'

import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { RuntimeClientError } from '../runtime/connection/types'
import { COMMAND_SPECS } from '../specs'
import {
  normalizeCommandPositionals,
  parseArgs,
  refuseStrippedCliCommand,
  resolveHelpPath,
  validateCommandAndFlags
} from './args'
import { getCreateReferenceInputs, parseReferenceInputs } from '../references/reference-input'
import { REFERENCE_HANDLERS } from '../references/reference'
import { PHASE1_STRIPPED_SURFACE_CODE } from '../../shared/personal/phase1-surface-policy'
import { getRepeatedStringFlag } from './flags'

describe('parseArgs', () => {
  it.each([
    [['agent', 'send', '--now', 'orca_session_id:abc', 'Run again'], 'now', 'text', 'Run again'],
    [['file', 'open', '--focus', 'src/App.tsx'], 'focus', 'path', 'src/App.tsx']
  ])('keeps the positional that follows a switch in %j', (argv, switchFlag, positional, value) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const parsed = normalizeCommandPositionals(COMMAND_SPECS, parseArgs(argv, paths, COMMAND_SPECS))

    expect(parsed.flags.get(switchFlag)).toBe(true)
    expect(parsed.flags.get(positional)).toBe(value)
  })

  it.each([
    [['terminal', 'send', '--text', 'hi', '--enter=true'], 'enter'],
    [['orchestration', 'reset', '--all=false'], 'all'],
    [['orchestration', 'send', '--subject', 'hi', '--interrupt=yes'], 'interrupt'],
    [['worktree', 'set', '--worktree', 'active', '--unread=x'], 'unread'],
    [['worktree', 'create', '--name', 'x', '--no-parent=true'], 'no-parent'],
    [['worktree', 'set', '--worktree', 'active', '--no-parent=true'], 'no-parent'],
    [['workspace', 'cleanup', 'rules', 'set', '--rule', 'merged', '--on=true'], 'on'],
    [['workspace', 'cleanup', 'rules', 'set', '--rule', 'merged', '--off=true'], 'off']
  ])('refuses a value for the switch in %j', (argv, flag) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const parsed = parseArgs(argv, paths, COMMAND_SPECS)

    expect(() => validateCommandAndFlags(COMMAND_SPECS, parsed)).toThrow(
      `--${flag} does not take a value.`
    )
  })

  it('refuses a value for every switch a usage line shows bare', () => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    for (const spec of COMMAND_SPECS) {
      for (const flag of spec.allowedFlags) {
        const shown = new RegExp(`--${flag}(?![\\w-])`).test(spec.usage)
        const shownWithValue = new RegExp(`--${flag}(=|\\s+\\[?[<\\w"'])`).test(spec.usage)
        if (CLI_GLOBAL_FLAGS.includes(flag) || !shown || shownWithValue) {
          continue
        }
        const parsed = parseArgs([...spec.path, `--${flag}=x`], paths, COMMAND_SPECS)
        expect
          .soft(
            () => validateCommandAndFlags(COMMAND_SPECS, parsed),
            `${spec.path.join(' ')} --${flag}`
          )
          .toThrow(`--${flag} does not take a value.`)
      }
    }
  })

  it.each([
    [['tab', 'move', '--tab', 't1', '--new-window']],
    [['tab', 'move', '--tab=t1', '--back']],
    [['tab', 'move', '--back', '--tab', 't1']]
  ])('reads the tab id after --tab in %j', (argv) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const parsed = normalizeCommandPositionals(COMMAND_SPECS, parseArgs(argv, paths, COMMAND_SPECS))

    expect(parsed.commandPath).toEqual(['tab', 'move'])
    expect(parsed.flags.get('tab')).toBe('t1')
    expect(() => validateCommandAndFlags(COMMAND_SPECS, parsed)).not.toThrow()
  })

  it.each([
    [['status', '--json'], true],
    [['status', '--json=true'], true],
    [['status', '--json=false'], false],
    [['status', '--json', '--json=false'], false],
    [['status', '--json=false', '--json'], true]
  ])('reads the global json switch in %j', (argv, on) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const parsed = parseArgs(argv, paths, COMMAND_SPECS)

    expect(parsed.flags.has('json')).toBe(on)
    expect(() => validateCommandAndFlags(COMMAND_SPECS, parsed)).not.toThrow()
  })

  it.each([
    [['status', '--help=true'], ['status']],
    [['status', '--help=false'], null]
  ])('reads the global help switch in %j', (argv, helpPath) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)

    expect(resolveHelpPath(parseArgs(argv, paths, COMMAND_SPECS))).toEqual(helpPath)
  })

  it.each([
    [['status', '--json='], 'json'],
    [['status', '--json=1'], 'json'],
    [['status', '--help=yes'], 'help']
  ])('keeps any other value of a global switch on in %j', (argv, flag) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)

    expect(parseArgs(argv, paths, COMMAND_SPECS).flags.get(flag)).toBe(true)
  })

  it.each([
    [['worktree', 'create', '--name', 'A', '--name', 'B'], 'name', ['B']],
    [['skills', 'install', '--skill', 'A', '--skill', 'B'], 'skill', ['A', 'B']],
    [
      ['reference', 'add', '--url', 'https://a.example', '--url', 'https://b.example'],
      'url',
      ['https://a.example', 'https://b.example']
    ]
  ])('keeps every repeat only where the command takes a list, in %j', (argv, flag, values) => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const parsed = parseArgs(argv, paths, COMMAND_SPECS)

    expect(getRepeatedStringFlag(parsed.flags, flag)).toEqual(values)
  })

  it('preserves a selector value that is also a registered command', () => {
    const parsed = parseArgs(
      ['--environment', 'status', 'worktree', 'list'],
      [['status'], ['worktree', 'list']]
    )

    expect(parsed.commandPath).toEqual(['worktree', 'list'])
    expect(parsed.flags.get('environment')).toBe('status')
  })

  it('preserves a selector value that is also a command group', () => {
    const parsed = parseArgs(
      ['--environment', 'worktree', 'status'],
      [['status'], ['worktree', 'list']]
    )

    expect(parsed.commandPath).toEqual(['status'])
    expect(parsed.flags.get('environment')).toBe('worktree')
  })

  it('normalizes partial positionals without conflicting later flag-supplied args', () => {
    const parsed = normalizeCommandPositionals(
      [
        {
          path: ['emulator', 'permissions'],
          summary: 'Permissions',
          usage: 'orca emulator permissions <op> <package> [permission]',
          allowedFlags: ['op', 'package', 'permission'],
          positionalArgs: ['op', 'package', 'permission']
        }
      ],
      parseArgs([
        'emulator',
        'permissions',
        'grant',
        '--package',
        'com.example.app',
        '--permission',
        'android.permission.CAMERA'
      ])
    )

    expect(parsed.commandPath).toEqual(['emulator', 'permissions'])
    expect(parsed.flags.get('op')).toBe('grant')
    expect(parsed.flags.get('package')).toBe('com.example.app')
    expect(parsed.flags.get('permission')).toBe('android.permission.CAMERA')
    expect(parsed.positionalFlagConflicts).toEqual([])
  })

  it('omits stripped Phase 1 flags from unknown-flag suggestions and validFlags while still accepting explicit stripped flags for runtime refusal', () => {
    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const cases: { argv: string[]; forbidden: string[] }[] = [
      {
        argv: ['orchestration', 'send', '--onn', 'laptop'],
        forbidden: ['on', 'on-client', 'environment', 'pairing-code', 'chat', 'item', 'file']
      },
      {
        argv: ['worktree', 'create', '--hos', 'laptop'],
        forbidden: [
          'host',
          'environment',
          'parent-environment',
          'pairing-code',
          'linear-issue',
          'gitlab-issue',
          'gitlab-mr',
          'reference-site'
        ]
      },
      {
        argv: ['repo', 'set', '--browser-profil', 'default'],
        forbidden: ['browser-profile', 'environment', 'pairing-code']
      }
    ]

    for (const { argv, forbidden } of cases) {
      const parsed = parseArgs(argv, paths, COMMAND_SPECS)
      let caught: unknown
      try {
        validateCommandAndFlags(COMMAND_SPECS, parsed)
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(RuntimeClientError)
      const data = (caught as RuntimeClientError).data as {
        validFlags?: string[]
        suggestions?: string[]
      }
      expect(Array.isArray(data.validFlags)).toBe(true)
      expect(Array.isArray(data.suggestions)).toBe(true)
      for (const hiddenFlag of forbidden) {
        expect(data.validFlags).not.toContain(hiddenFlag)
        expect(data.suggestions).not.toContain(hiddenFlag)
      }
    }

    const explicitStripped = parseArgs(
      ['orchestration', 'send', '--on', 'laptop', '--subject', 'hi'],
      paths,
      COMMAND_SPECS
    )
    expect(() => validateCommandAndFlags(COMMAND_SPECS, explicitStripped)).not.toThrow()
  })

  it.each([
    [['vm']],
    [['vm', 'recipe', 'doctor']],
    [['vm', 'env', 'doctor']],
    [['project', 'setup-create']],
    [['project', 'setup-update']],
    [['project', 'setup-delete']]
  ])('refuses stripped remote command %j with phase1_surface_disabled', (commandPath) => {
    let caught: unknown
    try {
      refuseStrippedCliCommand(commandPath)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(RuntimeClientError)
    expect((caught as RuntimeClientError).code).toBe(PHASE1_STRIPPED_SURFACE_CODE)
  })

  it('refuses --reference-site and bare Jira issue keys when external task integrations are disabled', async () => {
    expect(() => parseReferenceInputs(['ENG-123'])).toThrowError(
      expect.objectContaining({ code: PHASE1_STRIPPED_SURFACE_CODE })
    )
    expect(() =>
      getCreateReferenceInputs(
        new Map<string, string | boolean>([
          ['reference', 'https://github.com/acme/api/pull/1'],
          ['reference-site', 'site-1']
        ])
      )
    ).toThrowError(expect.objectContaining({ code: PHASE1_STRIPPED_SURFACE_CODE }))

    const mockContext = (flags: Map<string, string | boolean>) => ({
      flags,
      client: {} as never,
      cwd: '/tmp',
      json: false,
      rawArgs: []
    })

    await expect(
      REFERENCE_HANDLERS['reference add'](
        mockContext(
          new Map<string, string | boolean>([
            ['worktree', 'active'],
            ['reference-site', 'site-1'],
            ['url', 'https://github.com/acme/api/pull/1']
          ])
        )
      )
    ).rejects.toMatchObject({ code: PHASE1_STRIPPED_SURFACE_CODE })

    await expect(
      REFERENCE_HANDLERS['reference find'](
        mockContext(new Map<string, string | boolean>([['query', 'ENG-123']]))
      )
    ).rejects.toMatchObject({ code: PHASE1_STRIPPED_SURFACE_CODE })
  })
})
