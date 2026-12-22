import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveInvokedCliCommand, withInvokedCliCommandInNextStep } from './runtime-compatibility'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('resolveInvokedCliCommand', () => {
  it.each([
    ['C:\\Program Files\\Yueban IDE\\resources\\bin\\Yueban.exe', 'yueban'],
    ['/opt/yueban-ide/yueban-ide', 'yueban-ide'],
    ['/home/alice/yueban/out/yueban-dev', 'yueban-dev']
  ])('identifies the launcher at %s', (path, command) => {
    vi.stubEnv('ORCA_CLI_COMMAND', path)
    expect(resolveInvokedCliCommand()).toBe(command)
  })
})

describe('withInvokedCliCommandInNextStep', () => {
  it.runIf(process.platform === 'linux')(
    'rewrites executable commands without corrupting quoted selectors',
    () => {
      vi.stubEnv('ORCA_CLI_COMMAND', 'yueban-ide')
      expect(
        withInvokedCliCommandInNextStep(
          "Run `orca computer get-app-state --app <app> --json --environment 'orca dev'` to see what the app shows now."
        )
      ).toBe(
        "Run `yueban-ide computer get-app-state --app <app> --json --environment 'orca dev'` to see what the app shows now."
      )
      expect(
        withInvokedCliCommandInNextStep(
          "Run `orca computer get-app-state --app <app> --json --environment 'run orca dev'` to see what the app shows now."
        )
      ).toBe(
        "Run `yueban-ide computer get-app-state --app <app> --json --environment 'run orca dev'` to see what the app shows now."
      )
      expect(
        withInvokedCliCommandInNextStep(
          "orca status --environment 'it'\\''$ orca `orca dev`' --json"
        )
      ).toBe("yueban-ide status --environment 'it'\\''$ orca `orca dev`' --json")
      expect(
        withInvokedCliCommandInNextStep(
          "Do not re-run 'orca open' to recover, or check 'orca status --json'."
        )
      ).toBe("Do not re-run 'yueban-ide open' to recover, or check 'yueban-ide status --json'.")
      expect(withInvokedCliCommandInNextStep('Element "a`b" not found. Run `orca snapshot`.')).toBe(
        'Element "a`b" not found. Run `yueban-ide snapshot`.'
      )
    }
  )
})
