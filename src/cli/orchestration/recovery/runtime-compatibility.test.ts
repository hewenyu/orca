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
    vi.stubEnv('ORCA_CLI_COMMAND', 'C:\\Tools\\orca-personal-dev.exe')
    expect(() => resolvePackagedWindowsCompatibilityCommand()).toThrow(
      'did not provide a valid resume command'
    )
  })

  it('accepts a packaged orca-personal launcher path', () => {
    vi.stubEnv('ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('ORCA_CLI_COMMAND', '/usr/local/bin/orca-personal')
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('orca-personal')
  })
})

describe('resolveCompatibilityCliCommand', () => {
  it('names dev and branded launcher paths', () => {
    vi.stubEnv('ORCA_CLI_COMMAND', '/home/alice/orca/out/orca-dev')
    expect(resolveCompatibilityCliCommand()).toBe('orca-dev')

    vi.stubEnv('ORCA_CLI_COMMAND', '/usr/local/bin/orca-personal')
    expect(resolveCompatibilityCliCommand()).toBe('orca-personal')

    vi.stubEnv('ORCA_CLI_COMMAND', '/home/alice/orca/out/orca-personal-dev')
    expect(resolveCompatibilityCliCommand()).toBe('orca-personal-dev')
  })
})

describe('resolveOrchestrationCliExecutable', () => {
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
        { ORCA_USER_DATA_PATH: '/Users/orca-dev/Library/Application Support/orca-personal' },
        'darwin'
      )
    ).toBe(PERSONAL_BRAND.cliCommandName)
    expect(
      isDevCliInvocation({
        ORCA_USER_DATA_PATH: '/Users/orca-dev/Library/Application Support/orca-personal'
      })
    ).toBe(false)
    expect(
      isDevCliInvocation({
        ORCA_USER_DATA_PATH: 'C:\\Users\\orca-dev\\AppData\\Roaming\\orca-personal'
      })
    ).toBe(false)
    expect(
      isDevCliInvocation({
        ORCA_USER_DATA_PATH: 'C:\\Users\\alice\\AppData\\Roaming\\orca-dev-personal-wt\\foo'
      })
    ).toBe(true)
  })
})

describe('resolveInvokedCliCommand', () => {
  it('honors ORCA_CLI_COMMAND on macOS/Windows and falls back to platform Personal shims', () => {
    vi.stubEnv('ORCA_CLI_COMMAND', '/usr/local/bin/orca-personal')
    expect(resolveInvokedCliCommand('darwin')).toBe('orca-personal')

    vi.stubEnv('ORCA_CLI_COMMAND', 'C:\\Program Files\\Orca Personal\\resources\\bin\\orca.exe')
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
})

describe('withInvokedCliCommandInNextStep', () => {
  it.runIf(process.platform === 'linux')(
    'rewrites executable commands without corrupting quoted selectors',
    () => {
      vi.stubEnv('ORCA_CLI_COMMAND', 'orca-ide')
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
