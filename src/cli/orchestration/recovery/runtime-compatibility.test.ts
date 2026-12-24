import { afterEach, describe, expect, it, vi } from 'vitest'
import { PERSONAL_BRAND } from '../../../shared/app-lifecycle/identity/personal-brand'
import { resolveOrchestrationCliExecutable } from './orchestration-recovery-command'
import {
  isDevCliInvocation,
  resolveCompatibilityCliCommand,
  resolveInvokedCliCommand,
  resolvePackagedWindowsCompatibilityCommand,
  withInvokedCliCommandInNextStep
} from './runtime-compatibility'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('resolvePackagedWindowsCompatibilityCommand', () => {
  it('accepts the packaged launcher path a shared tool process publishes', () => {
    vi.stubEnv('ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv(
      'ORCA_CLI_COMMAND',
      'C:\\Users\\alice\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe'
    )
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('orca')
  })

  it('accepts a POSIX orca-ide path', () => {
    vi.stubEnv('ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('ORCA_CLI_COMMAND', '/opt/stably-orca/orca-ide')
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('orca-ide')
  })

  it('accepts mixed-case Windows executable basenames', () => {
    vi.stubEnv('ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('ORCA_CLI_COMMAND', 'C:\\Program Files\\Orca\\resources\\bin\\Orca.exe')
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('orca')
  })

  it('still refuses anything that is not the Orca launcher', () => {
    vi.stubEnv('ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('ORCA_CLI_COMMAND', 'C:\\Tools\\orca-dev.exe')
    expect(() => resolvePackagedWindowsCompatibilityCommand()).toThrow(
      'did not provide a valid resume command'
    )
    vi.stubEnv('ORCA_CLI_COMMAND', 'C:\\Tools\\sunshine-dev.exe')
    expect(() => resolvePackagedWindowsCompatibilityCommand()).toThrow(
      'did not provide a valid resume command'
    )
  })

  it('accepts a packaged sunshine launcher path', () => {
    vi.stubEnv('ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('ORCA_CLI_COMMAND', '/usr/local/bin/sunshine')
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('sunshine')
  })
})

describe('resolveCompatibilityCliCommand', () => {
  it('prefers SUNSHINE_CLI_COMMAND and ignores upstream Orca paths in ORCA_CLI_COMMAND', () => {
    vi.stubEnv('SUNSHINE_CLI_COMMAND', '/home/alice/orca/out/sunshine-dev')
    vi.stubEnv('ORCA_CLI_COMMAND', '/Applications/Orca.app/Contents/Resources/bin/orca')
    expect(resolveCompatibilityCliCommand('darwin')).toBe('sunshine-dev')

    vi.stubEnv('SUNSHINE_CLI_COMMAND', '')
    vi.stubEnv('ORCA_DEV_CLI_INVOCATION', '')
    vi.stubEnv('ORCA_DEV_REPO_ROOT', '')
    vi.stubEnv('ORCA_USER_DATA_PATH', '')
    vi.stubEnv('ORCA_CLI_COMMAND', '/Applications/Orca.app/Contents/Resources/bin/orca')
    expect(resolveCompatibilityCliCommand('darwin')).toBe(PERSONAL_BRAND.cliCommandName)

    vi.stubEnv('ORCA_CLI_COMMAND', 'orca')
    expect(resolveCompatibilityCliCommand('darwin')).toBe(PERSONAL_BRAND.cliCommandName)

    vi.stubEnv('ORCA_CLI_COMMAND', '/home/alice/orca/out/orca-dev')
    expect(resolveCompatibilityCliCommand('darwin')).toBe(PERSONAL_BRAND.cliCommandName)

    vi.stubEnv('ORCA_CLI_COMMAND', '/usr/local/bin/sunshine')
    expect(resolveCompatibilityCliCommand('darwin')).toBe('sunshine')

    vi.stubEnv('ORCA_CLI_COMMAND', '/home/alice/orca/out/sunshine-dev')
    expect(resolveCompatibilityCliCommand('darwin')).toBe('sunshine-dev')
  })
})

describe('resolveOrchestrationCliExecutable', () => {
  it('prefers SUNSHINE_CLI_COMMAND and ignores upstream Orca paths in ORCA_CLI_COMMAND', () => {
    expect(
      resolveOrchestrationCliExecutable(
        {
          SUNSHINE_CLI_COMMAND: '/usr/local/bin/sunshine-dev',
          ORCA_CLI_COMMAND: '/Applications/Orca.app/Contents/Resources/bin/orca'
        },
        'darwin'
      )
    ).toBe('/usr/local/bin/sunshine-dev')

    expect(
      resolveOrchestrationCliExecutable(
        { ORCA_CLI_COMMAND: '/Applications/Orca.app/Contents/Resources/bin/orca' },
        'darwin'
      )
    ).toBe(PERSONAL_BRAND.cliCommandName)

    expect(resolveOrchestrationCliExecutable({ ORCA_CLI_COMMAND: 'orca' }, 'darwin')).toBe(
      PERSONAL_BRAND.cliCommandName
    )

    expect(
      resolveOrchestrationCliExecutable(
        { ORCA_CLI_COMMAND: 'C:\\Program Files\\Sunshine\\resources\\bin\\orca.exe' },
        'win32'
      )
    ).toBe('C:\\Program Files\\Sunshine\\resources\\bin\\orca.exe')
  })

  it('uses PERSONAL_BRAND.devCliCommandName when ORCA_DEV_REPO_ROOT is set', () => {
    expect(resolveOrchestrationCliExecutable({ ORCA_DEV_REPO_ROOT: '/tmp/orca' }, 'darwin')).toBe(
      PERSONAL_BRAND.devCliCommandName
    )
  })

  it('defaults to PERSONAL_BRAND.cliCommandName on macOS/Linux and orca on Windows', () => {
    expect(resolveOrchestrationCliExecutable({}, 'darwin')).toBe(PERSONAL_BRAND.cliCommandName)
    expect(resolveOrchestrationCliExecutable({}, 'linux')).toBe(PERSONAL_BRAND.cliCommandName)
    expect(resolveOrchestrationCliExecutable({}, 'win32')).toBe('orca')
    expect(
      resolveOrchestrationCliExecutable(
        { ORCA_USER_DATA_PATH: `/tmp/${PERSONAL_BRAND.devUserDataDirName}` },
        'darwin'
      )
    ).toBe(PERSONAL_BRAND.devCliCommandName)
    expect(
      resolveOrchestrationCliExecutable(
        { ORCA_USER_DATA_PATH: `/tmp/${PERSONAL_BRAND.worktreeDevProfilesDirName}/foo` },
        'darwin'
      )
    ).toBe(PERSONAL_BRAND.devCliCommandName)
    expect(
      resolveOrchestrationCliExecutable(
        { ORCA_USER_DATA_PATH: '/Users/orca-dev/Library/Application Support/sunshine' },
        'darwin'
      )
    ).toBe(PERSONAL_BRAND.cliCommandName)
    expect(
      isDevCliInvocation({
        ORCA_USER_DATA_PATH: '/Users/orca-dev/Library/Application Support/sunshine'
      })
    ).toBe(false)
    expect(
      isDevCliInvocation({
        ORCA_USER_DATA_PATH: 'C:\\Users\\orca-dev\\AppData\\Roaming\\sunshine'
      })
    ).toBe(false)
    expect(
      isDevCliInvocation({
        ORCA_USER_DATA_PATH: 'C:\\Users\\alice\\AppData\\Roaming\\sunshine-dev-wt\\foo'
      })
    ).toBe(true)
  })
})

describe('resolveInvokedCliCommand', () => {
  it('honors ORCA_CLI_COMMAND on macOS/Windows and falls back to platform Sunshine shims', () => {
    vi.stubEnv('ORCA_CLI_COMMAND', '/usr/local/bin/sunshine')
    expect(resolveInvokedCliCommand('darwin')).toBe('sunshine')

    vi.stubEnv('ORCA_CLI_COMMAND', 'C:\\Program Files\\Sunshine\\resources\\bin\\orca.exe')
    expect(resolveInvokedCliCommand('win32')).toBe('orca')

    vi.stubEnv('ORCA_CLI_COMMAND', '')
    vi.stubEnv('ORCA_DEV_CLI_INVOCATION', '')
    vi.stubEnv('ORCA_DEV_REPO_ROOT', '')
    vi.stubEnv('ORCA_USER_DATA_PATH', '')
    expect(resolveInvokedCliCommand('darwin')).toBe(PERSONAL_BRAND.cliCommandName)
    expect(resolveInvokedCliCommand('linux')).toBe(PERSONAL_BRAND.cliCommandName)
    expect(resolveInvokedCliCommand('win32')).toBe('orca')

    vi.stubEnv('ORCA_DEV_REPO_ROOT', '/tmp/orca')
    expect(resolveCompatibilityCliCommand('darwin')).toBe(PERSONAL_BRAND.devCliCommandName)
    expect(resolveInvokedCliCommand('darwin')).toBe(PERSONAL_BRAND.devCliCommandName)

    vi.stubEnv('ORCA_DEV_REPO_ROOT', '')
    vi.stubEnv('ORCA_DEV_CLI_INVOCATION', '1')
    expect(resolveInvokedCliCommand('darwin')).toBe(PERSONAL_BRAND.devCliCommandName)
    expect(resolveInvokedCliCommand('win32')).toBe(PERSONAL_BRAND.devCliCommandName)
  })

  it('prefers SUNSHINE_CLI_COMMAND and unconditionally ignores upstream Orca ORCA_CLI_COMMAND', () => {
    const originalArgv = process.argv
    try {
      vi.stubEnv('ORCA_DEV_CLI_INVOCATION', '')
      vi.stubEnv('ORCA_DEV_REPO_ROOT', '')
      vi.stubEnv('ORCA_USER_DATA_PATH', '')
      vi.stubEnv('SUNSHINE_CLI_COMMAND', '/usr/local/bin/sunshine-dev')
      vi.stubEnv('ORCA_CLI_COMMAND', '/Applications/Orca.app/Contents/Resources/bin/orca')
      process.argv = ['node', 'out/cli/index.js']
      expect(resolveInvokedCliCommand('darwin')).toBe('sunshine-dev')

      vi.stubEnv('SUNSHINE_CLI_COMMAND', '')
      vi.stubEnv('ORCA_CLI_COMMAND', '/Applications/Orca.app/Contents/Resources/bin/orca')
      expect(resolveInvokedCliCommand('darwin')).toBe(PERSONAL_BRAND.cliCommandName)

      vi.stubEnv('ORCA_CLI_COMMAND', 'orca')
      expect(resolveInvokedCliCommand('darwin')).toBe(PERSONAL_BRAND.cliCommandName)

      process.argv = ['node', '/Applications/Sunshine.app/Contents/Resources/bin/sunshine']
      expect(resolveInvokedCliCommand('darwin')).toBe('sunshine')

      process.argv = ['node', '/usr/local/bin/sunshine-dev']
      expect(resolveInvokedCliCommand('darwin')).toBe('sunshine-dev')
    } finally {
      process.argv = originalArgv
    }
  })
})

describe('withInvokedCliCommandInNextStep', () => {
  it('rewrites orca after Did you mean: and comma separators', () => {
    vi.stubEnv('SUNSHINE_CLI_COMMAND', '/usr/local/bin/sunshine')
    expect(
      withInvokedCliCommandInNextStep('Did you mean: orca worktree list, orca worktree show')
    ).toBe('Did you mean: sunshine worktree list, sunshine worktree show')
  })

  it.runIf(process.platform === 'linux')(
    'rewrites executable commands without corrupting quoted selectors',
    () => {
      vi.stubEnv('SUNSHINE_CLI_COMMAND', 'orca-ide')
      expect(
        withInvokedCliCommandInNextStep(
          "Run `orca computer get-app-state --app <app> --json --environment 'orca dev'` to see what the app shows now."
        )
      ).toBe(
        "Run `orca-ide computer get-app-state --app <app> --json --environment 'orca dev'` to see what the app shows now."
      )
      expect(
        withInvokedCliCommandInNextStep(
          "Run `orca computer get-app-state --app <app> --json --environment 'run orca dev'` to see what the app shows now."
        )
      ).toBe(
        "Run `orca-ide computer get-app-state --app <app> --json --environment 'run orca dev'` to see what the app shows now."
      )
      expect(
        withInvokedCliCommandInNextStep(
          "orca status --environment 'it'\\''$ orca `orca dev`' --json"
        )
      ).toBe("orca-ide status --environment 'it'\\''$ orca `orca dev`' --json")
      expect(
        withInvokedCliCommandInNextStep(
          "Do not re-run 'orca open' to recover, or check 'orca status --json'."
        )
      ).toBe("Do not re-run 'orca-ide open' to recover, or check 'orca-ide status --json'.")
      expect(withInvokedCliCommandInNextStep('Element "a`b" not found. Run `orca snapshot`.')).toBe(
        'Element "a`b" not found. Run `orca-ide snapshot`.'
      )
    }
  )
})
