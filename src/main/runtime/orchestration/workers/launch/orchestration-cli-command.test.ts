import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getAppEnvironment,
  hasAppEnvironment,
  setAppEnvironment,
  type AppEnvironment
} from '../../../../../shared/app-lifecycle/app-environment'
import { PERSONAL_BRAND } from '../../../../../shared/app-lifecycle/identity/personal-brand'
import {
  localOrchestrationCliCommand,
  resolveTerminalOrchestrationCliCommand,
  runtimeOrchestrationCliCommand
} from './orchestration-cli-command'

const APP_ENV_SLOT = Symbol.for('orca.host.appEnvironment')
let originalAppEnv: AppEnvironment | null = null

beforeEach(() => {
  originalAppEnv = hasAppEnvironment() ? getAppEnvironment() : null
})

afterEach(() => {
  if (originalAppEnv) {
    setAppEnvironment(originalAppEnv)
  } else {
    Reflect.deleteProperty(globalThis, APP_ENV_SLOT)
  }
})

describe('orchestration CLI command resolution', () => {
  it('uses orca-ide on native Linux desktops and keeps sunshine on headless Linux, SSH, macOS, and native Windows', () => {
    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        hostPlatform: 'linux',
        skipLinuxRename: false
      })
    ).toBe('orca-ide')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        hostPlatform: 'linux',
        skipLinuxRename: true
      })
    ).toBe(PERSONAL_BRAND.cliCommandName)

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: 'ssh-host-1',
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        hostPlatform: 'linux',
        skipLinuxRename: false
      })
    ).toBe(PERSONAL_BRAND.cliCommandName)

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/home/alice/repo',
        runtimeCliCommand: 'orca-dev',
        hostPlatform: 'linux',
        skipLinuxRename: false
      })
    ).toBe('orca-dev')

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/Users/alice/repo',
        hostPlatform: 'darwin'
      })
    ).toBe(PERSONAL_BRAND.cliCommandName)

    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: true,
        worktreeId: 'repo::\\\\wsl.localhost\\Ubuntu\\home\\alice\\repo',
        hostPlatform: 'win32'
      })
    ).toBe('orca-ide')

    const baseAppEnv: AppEnvironment = originalAppEnv ?? {
      getPath: () => '/tmp',
      getAppPath: () => '/tmp',
      getVersion: () => '0.0.0-test',
      isPackaged: () => true,
      onWillQuit: () => {},
      exit: () => {},
      getAppMetrics: () => []
    }

    setAppEnvironment({
      ...baseAppEnv,
      isPackaged: () => true,
      getCliLauncherPath: () => null
    })
    expect(localOrchestrationCliCommand('linux')).toBe('orca-ide')

    setAppEnvironment({
      ...baseAppEnv,
      isPackaged: () => true,
      getCliLauncherPath: () => '/usr/local/bin/orca'
    })
    expect(localOrchestrationCliCommand('linux')).toBe(PERSONAL_BRAND.cliCommandName)

    setAppEnvironment({
      ...baseAppEnv,
      isPackaged: () => false
    })
    expect(runtimeOrchestrationCliCommand()).toBe(PERSONAL_BRAND.devCliCommandName)
    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/Users/alice/repo',
        runtimeCliCommand: 'sunshine',
        hostPlatform: 'darwin'
      })
    ).toBe('sunshine')
    expect(
      resolveTerminalOrchestrationCliCommand({
        connectionId: null,
        isWsl: false,
        worktreeId: 'repo::/Users/alice/repo',
        runtimeCliCommand: 'sunshine-dev',
        hostPlatform: 'darwin'
      })
    ).toBe('sunshine-dev')
  })
})
