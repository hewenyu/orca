import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import type * as NodeOs from 'node:os'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentHookInstallStatus } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { setAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'

const { homedirMock } = vi.hoisted(() => ({ homedirMock: vi.fn<() => string>() }))

vi.mock('node:os', async () => {
  const actual = await vi.importActual<typeof NodeOs>('node:os')
  return { ...actual, homedir: homedirMock }
})

import { antigravityHookService } from '../../../antigravity/hook-service'
import { claudeHookService } from '../../../claude/hook-service'
import { parseHooksJsonText, readHooksJsonWithRaw } from './hooks-json-read'

type Installer = {
  getStatus: () => AgentHookInstallStatus
  install: () => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
  remove: () => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
}

const INSTALLERS: [string, Installer][] = [
  ['Antigravity', antigravityHookService],
  ['Claude', claudeHookService]
]
const NUL_FILLED = Buffer.alloc(1_866)
const USER_SETTINGS = '{\n  "userSetting": "kept"\n}\n'

let home = ''
setAppEnvironment({
  getPath: () => join(home, 'userData'),
  getAppPath: () => join(home, 'app'),
  getVersion: () => '0.0.0',
  isPackaged: () => false,
  onWillQuit: () => {},
  exit: () => {},
  getAppMetrics: () => []
})
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-blank-hook-installers-'))
  homedirMock.mockReturnValue(home)
  vi.stubEnv('APPDATA', join(home, 'AppData', 'Roaming'))
  vi.stubEnv('CLAUDE_CONFIG_DIR', '')
  vi.stubEnv('FACTORY_HOME_OVERRIDE', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

/** Installs over the user's settings, so the rolling .bak holds them together with Orca's hooks. */
async function installedBackup(installer: Installer): Promise<string> {
  const configPath = installer.getStatus().configPath
  mkdirSync(dirname(configPath), { recursive: true })
  writeFileSync(configPath, USER_SETTINGS)
  await installer.install()
  const installed = readFileSync(configPath, 'utf8')
  writeFileSync(`${configPath}.bak`, installed)
  return installed
}

it.each(INSTALLERS)(
  '%s rebuilds a NUL-filled config from its .bak without rotating that .bak',
  async (_name, installer) => {
    const backup = await installedBackup(installer)
    const configPath = installer.getStatus().configPath
    writeFileSync(configPath, NUL_FILLED)

    expect(installer.getStatus().state).toBe('installed')
    // The .bak already holds Orca's hooks, so only the blank bytes on disk make this write.
    expect((await installer.install()).state).toBe('installed')
    expect(readFileSync(configPath, 'utf8')).toBe(backup)
    expect(readFileSync(`${configPath}.bak`, 'utf8')).toBe(backup)
  }
)

it("leaves a 0-byte config and its .bak untouched, since emptying it may be the user's edit", async () => {
  const backup = await installedBackup(claudeHookService)
  const configPath = claudeHookService.getStatus().configPath
  writeFileSync(configPath, '')

  expect(claudeHookService.getStatus().state).toBe('error')
  expect((await claudeHookService.install()).state).toBe('error')
  expect(readFileSync(configPath, 'utf8')).toBe('')
  expect(readFileSync(`${configPath}.bak`, 'utf8')).toBe(backup)
})

describe('readHooksJsonWithRaw', () => {
  const configPath = (): string => join(home, 'hooks.json')

  it('rebuilds a NUL-filled file from its .bak and keeps the NUL bytes as raw', () => {
    writeFileSync(configPath(), NUL_FILLED)
    writeFileSync(`${configPath()}.bak`, USER_SETTINGS)

    expect(readHooksJsonWithRaw(configPath())).toEqual({
      raw: NUL_FILLED.toString('utf8'),
      config: { userSetting: 'kept' }
    })
  })

  it.each([
    ['no .bak', () => {}],
    ['a blank .bak', () => writeFileSync(`${configPath()}.bak`, NUL_FILLED)],
    ['an unparsable .bak', () => writeFileSync(`${configPath()}.bak`, '{"userSetting":')]
  ])('leaves a blank file unparsable with %s', (_label, writeBackup) => {
    for (const blank of ['', ' \n', NUL_FILLED.toString('utf8')]) {
      expect(parseHooksJsonText(blank)).toBeNull()
      writeFileSync(configPath(), blank)
      writeBackup()
      expect(readHooksJsonWithRaw(configPath())).toEqual({ raw: blank, config: null })
    }
  })

  it.skipIf(process.platform === 'win32')('refuses a symlinked .bak', () => {
    const linkTarget = join(home, 'elsewhere.json')
    writeFileSync(linkTarget, USER_SETTINGS)
    symlinkSync(linkTarget, `${configPath()}.bak`)
    writeFileSync(configPath(), NUL_FILLED)

    expect(readHooksJsonWithRaw(configPath()).config).toBeNull()
  })

  it('never reads the .bak of a half-written file', () => {
    const halfWritten = '{"hooks": {}\0\0\0'
    writeFileSync(configPath(), halfWritten)
    writeFileSync(`${configPath()}.bak`, USER_SETTINGS)

    expect(readHooksJsonWithRaw(configPath())).toEqual({ raw: halfWritten, config: null })
  })
})
