import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import type * as NodeOs from 'node:os'
import { join, resolve, sep } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentHookConsentGlobalSettings } from '../../../shared/agent-hook-listener/configuration/agent-hook-consent'
import type { AgentHookTarget } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { runCodexHookPassRequest } from '../../codex/hooks/installation/codex-hook-pass-worker'
import { prepareCodexPinnedLaunchHome } from '../../codex/history/resume/codex-pinned-launch-home-preparation'
import { claudeHookService } from '../../claude/hook-service'
import { codexHookService } from '../../codex/hooks/installation/hook-service'
import { reconcileRetainedCodexHookHomes } from '../../codex/hooks/installation/retained-codex-hook-state'
import { createCodexRuntimeHomeLaunchPreparation } from '../../codex/configuration/homes/codex-runtime-home-launch-preparation'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import * as hashes from '../../codex/trust/hooks/codex-hook-hash-lookup'
import { grantCodexProjectTrust } from '../../codex/trust/project-trust/codex-project-trust-transaction'
import { runExclusivelyForCodexTrustConfig } from '../../codex/trust/toml/codex-trust-config-mutation-queue'
import {
  reconcileStartupManagedAgentHooks,
  startDesktopAgentHooks
} from './managed-agent-hook-startup'
import {
  _internals as reconciliation,
  reconcileCodexHooksForLaunch
} from '../../codex/hooks/reconciliation/codex-hook-reconcile'

import {
  applyAgentStatusHooksEnabled,
  installManagedAgentHooks
} from './managed-agent-hook-controls'
import { clearManagedAgentHookOutcomes } from './managed-agent-hook-status-report'

function suspension() {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  return {
    entered: entered.promise,
    release: release.resolve,
    pause: () => {
      entered.resolve()
      return release.promise
    }
  }
}

let mirrorGate: ReturnType<typeof suspension> | undefined
let installGate: ReturnType<typeof suspension> | undefined
const mockedHome = vi.hoisted(() => ({ current: '' }))

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeOs>()
  return {
    ...actual,
    homedir: () => mockedHome.current || actual.homedir()
  }
})
vi.mock('../../codex/trust/project-trust/codex-project-trust-worker-client', () => ({
  runCodexHookPassOnTrustWorker: async (request: Parameters<typeof runCodexHookPassRequest>[0]) => {
    if (request.mode === 'mirror' && mirrorGate) {
      await mirrorGate.pause()
    }
    if (request.mode === 'install' && installGate) {
      await installGate.pause()
    }
    return runCodexHookPassRequest(request)
  }
}))

const TEST_AGENTS: readonly AgentHookTarget[] = ['claude', 'codex', 'antigravity']
type EnabledHookSettings = AgentHookConsentGlobalSettings & { agentStatusHooksEnabled: true }

function createFakeBin(dir: string, name: string): string {
  const fileName = process.platform === 'win32' ? `${name}.cmd` : name
  const binPath = join(dir, fileName)
  writeFileSync(binPath, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n', 'utf8')
  if (process.platform !== 'win32') {
    chmodSync(binPath, 0o755)
  }
  return binPath
}

function managedScriptFileName(agent: string): string {
  return process.platform === 'win32' ? `${agent}-hook.cmd` : `${agent}-hook.sh`
}

describe('managed hook selection', () => {
  let overrides: Record<string, string>
  let testHome = ''

  beforeEach(() => {
    clearManagedAgentHookOutcomes()
    hashes._internals.resetForTesting()
    testHome = mkdtempSync(join(tmpdir(), 'orca-hook-controls-v3-'))
    mockedHome.current = testHome
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(testHome, '.claude'))
    vi.stubEnv('CODEX_HOME', join(testHome, '.codex'))
    vi.stubEnv('XDG_CONFIG_HOME', join(testHome, '.config'))
    vi.stubEnv('APPDATA', join(testHome, 'AppData', 'Roaming'))
    vi.stubEnv('ORCA_USER_DATA_PATH', join(testHome, 'orca-user-data'))
    vi.stubEnv('ORCA_USER_DATA_DIR', join(testHome, 'orca-user-data'))
    const binDir = join(testHome, 'bin')
    mkdirSync(binDir, { recursive: true })
    overrides = Object.fromEntries(
      TEST_AGENTS.map((agent) => [agent, createFakeBin(binDir, agent)])
    )
  })
  afterEach(() => {
    hashes._internals.resetForTesting()
    reconciliation.resetForTesting()
    mirrorGate = undefined
    installGate = undefined
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    const resolvedTmp = resolve(tmpdir())
    const resolvedHome = resolve(testHome)
    if (testHome && resolvedHome.startsWith(`${resolvedTmp}${sep}`)) {
      rmSync(testHome, { recursive: true, force: true })
    }
    testHome = ''
    mockedHome.current = ''
  })
  const admitted: EnabledHookSettings = {
    agentStatusHooksEnabled: true,
    agentHookAdmission: { version: 3, phase: 'settled', selectedHookIds: ['claude'] }
  }

  it('leaves user hooks alone until enabled and never writes to an unselected CLI', async () => {
    mkdirSync(join(testHome, '.codex'))
    const codex = join(testHome, '.codex', 'hooks.json')
    const sentinel = codexStopHook('my-personal-command')
    writeFileSync(codex, sentinel)
    const settings = { ...admitted, agentCmdOverrides: overrides }
    await installManagedAgentHooks(
      { ...settings, agentStatusHooksEnabled: false },
      { agents: TEST_AGENTS }
    )
    const claude = join(testHome, '.claude', 'settings.json')
    expect(existsSync(claude)).toBe(false)
    expect(existsSync(join(testHome, '.yueban'))).toBe(false)
    await installManagedAgentHooks(settings, { agents: TEST_AGENTS })
    expect(JSON.parse(readFileSync(claude, 'utf8')).hooks.SessionStart.length).toBeGreaterThan(0)
    expect(readFileSync(codex, 'utf8')).toBe(sentinel)
  })

  it('drains started work before removal and releases the queue on failure', async () => {
    const gate = suspension()
    vi.spyOn(claudeHookService, 'refreshManagedScripts').mockImplementationOnce(gate.pause)
    const settings = { ...allSelected, agentCmdOverrides: overrides }
    const install = installManagedAgentHooks(settings, { agents: ['claude'] })
    await gate.entered
    const remove = applyAgentStatusHooksEnabled(false, settings, { agents: ['claude'] })
    gate.release()
    await Promise.all([install, remove])
    const config = join(testHome, '.claude', 'settings.json')
    const contents = existsSync(config) ? readFileSync(config, 'utf8') : ''
    expect(contents).not.toContain(managedScriptFileName('claude'))
    await expect(
      installManagedAgentHooks(settings, {
        agents: ['claude'],
        shouldContinue: () => {
          throw new Error('cancelled')
        }
      })
    ).rejects.toThrow('cancelled')
    const [status] = await installManagedAgentHooks(settings, { agents: ['claude'] })
    expect(status.state).toBe('installed')
  })

  it('removes a disabled agent outside the positive selection and preserves user settings', async () => {
    const dir = join(testHome, '.claude')
    mkdirSync(dir)
    const path = join(dir, 'settings.json')
    const saved = { model: 'keep', statusLine: { type: 'command', command: 'my-status-line' } }
    writeFileSync(path, JSON.stringify(saved))
    await installManagedAgentHooks(
      { ...admitted, agentCmdOverrides: overrides },
      { agents: ['claude'] }
    )
    expect(JSON.parse(readFileSync(path, 'utf8')).hooks.SessionStart.length).toBeGreaterThan(0)
    await applyAgentStatusHooksEnabled(
      true,
      {
        agentHookAdmission: { version: 3, phase: 'settled', selectedHookIds: ['codex'] },
        disabledTuiAgents: ['claude']
      },
      { agents: ['claude'], shouldContinue: () => false }
    )
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject(saved)
    expect(readFileSync(path, 'utf8')).not.toContain(managedScriptFileName('claude'))
  })

  function codexStopHook(command: string): string {
    return JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } })
  }

  function codexHomes() {
    const systemHomePath = join(testHome, '.codex')
    const runtimeHomePath = join(testHome, 'managed')
    mkdirSync(systemHomePath)
    mkdirSync(runtimeHomePath)
    const retired = codexStopHook('/bin/sh "/old/agent-hooks/codex-hook.sh"')
    const systemHooks = join(systemHomePath, 'hooks.json')
    const runtimeHooks = join(runtimeHomePath, 'hooks.json')
    writeFileSync(systemHooks, retired)
    return { systemHomePath, runtimeHomePath, retired, systemHooks, runtimeHooks }
  }

  const allSelected: EnabledHookSettings = {
    agentStatusHooksEnabled: true,
    agentHookAdmission: { version: 3, phase: 'settled' }
  }
  it.each([true, false])(
    'retained homes use live permission only on admitted profiles (%s)',
    async (hasAdmission) => {
      const { runtimeHomePath, runtimeHooks } = codexHomes()
      const other = join(testHome, 'other')
      mkdirSync(other)
      let settings = { ...(hasAdmission ? allSelected : {}), agentStatusHooksEnabled: true }
      const gate = suspension()
      installGate = gate
      const work = reconcileRetainedCodexHookHomes({
        hookService: codexHookService,
        settings,
        getSettings: () => settings,
        runtimeHomePaths: [runtimeHomePath, other]
      })
      await gate.entered
      settings = { ...settings, agentStatusHooksEnabled: false }
      gate.release()
      await work
      if (hasAdmission) {
        expect(existsSync(join(other, 'hooks.json'))).toBe(false)
      } else {
        expect(readFileSync(runtimeHooks, 'utf8')).toContain(managedScriptFileName('codex'))
        expect(readFileSync(join(other, 'hooks.json'), 'utf8')).toContain('codex-hook')
      }
    }
  )

  function startAccount(home: string, getSettings: () => AgentHookConsentGlobalSettings) {
    vi.spyOn(hashes, 'resolveCodexHookAnswer').mockResolvedValue(hashes.CODEX_ANSWER_AWAITED)
    vi.spyOn(hashes, 'resolveCodexHookAnswerForLaunch').mockResolvedValue(
      hashes.CODEX_ANSWER_AWAITED
    )
    vi.spyOn(hashes, 'resolveAppCodexPath').mockResolvedValue(join(testHome, 'bin', 'codex'))
    startDesktopAgentHooks({
      store: {
        profileBornThisLoad: false,
        getSettings,
        updateSettingsAndFlush: async () => {}
      },
      providerMaintenanceReady: Promise.resolve(),
      isPackaged: false,
      installManagedHooks: false,
      isQuitting: () => false,
      resolveCodexAccountHomes: () => [home],
      resolveCodexLaunchHome: () => home
    })
    return reconciliation.settledForTesting()
  }

  it('removes managed hooks from a separate account on explicit off, preserving user hooks', async () => {
    const { runtimeHomePath, runtimeHooks, systemHooks } = codexHomes()
    writeFileSync(systemHooks, codexStopHook('keep-me'))
    let settings = { ...allSelected, agentStatusHooksEnabled: true }
    await startAccount(runtimeHomePath, () => settings)
    expect(readFileSync(runtimeHooks, 'utf8')).toContain(managedScriptFileName('codex'))
    settings = { ...settings, agentStatusHooksEnabled: false }
    const [status] = await applyAgentStatusHooksEnabled(false, settings, { agents: ['codex'] })
    expect(status.managedHooksPresent).toBe(false)
    expect(readFileSync(runtimeHooks, 'utf8')).not.toContain(managedScriptFileName('codex'))
    expect(readFileSync(runtimeHooks, 'utf8')).toContain('keep-me')
  })

  it('strips a relocated managed command from a previously prepared account on Off', async () => {
    const { runtimeHomePath, runtimeHooks, retired } = codexHomes()
    writeFileSync(runtimeHooks, retired)
    const settings = { ...allSelected, agentStatusHooksEnabled: false }
    await startAccount(runtimeHomePath, () => settings)
    await applyAgentStatusHooksEnabled(false, settings, { agents: ['codex'] })
    expect(readFileSync(runtimeHooks, 'utf8')).not.toContain('/old/')
  })

  it('does not rewrite the selected account when managed startup finishes after Codex', async () => {
    const { runtimeHomePath, runtimeHooks } = codexHomes()
    const settings = {
      agentStatusHooksEnabled: true,
      agentHookAdmission: { version: 3, phase: 'settled', selectedHookIds: ['codex'] },
      agentCmdOverrides: { codex: createFakeBin(join(testHome, 'bin'), 'codex') }
    } satisfies NonNullable<Parameters<typeof installManagedAgentHooks>[0]>
    await startAccount(runtimeHomePath, () => settings)
    expect(readFileSync(runtimeHooks, 'utf8')).toContain(managedScriptFileName('codex'))
    const edited = '{"hooks":{}}'
    writeFileSync(runtimeHooks, edited)
    await reconcileStartupManagedAgentHooks({
      getSettings: () => settings,
      isQuitting: () => false,
      shouldHydrateShellPath: false
    })
    expect(readFileSync(runtimeHooks, 'utf8')).toBe(edited)
    await codexHookService.reconcileHooks()
    expect(readFileSync(runtimeHooks, 'utf8')).toContain(managedScriptFileName('codex'))
  })

  it('finishes a pinned real-home launch while account repair is suspended', async () => {
    const { runtimeHomePath, runtimeHooks, systemHooks } = codexHomes()
    let settings = admitted
    await startAccount(runtimeHomePath, () => settings)
    settings = allSelected
    const gate = suspension()
    installGate = gate
    const repair = codexHookService.reconcileHooks()
    const launch = reconcileCodexHooksForLaunch()
    try {
      await gate.entered
      expect(await Promise.race([launch.then(() => true), setImmediate(false)])).toBe(true)
    } finally {
      gate.release()
      await Promise.all([repair, launch])
    }
    expect((await repair).managedHooksPresent).toBe(true)
    expect(readFileSync(runtimeHooks, 'utf8')).toContain(managedScriptFileName('codex'))
    expect(readFileSync(systemHooks, 'utf8')).not.toContain('/old/')
  })

  it('keeps a real-home launch held and prepares the selected account on enable', async () => {
    const { runtimeHomePath, runtimeHooks, systemHooks, retired } = codexHomes()
    let settings = admitted
    const startup = startAccount(runtimeHomePath, () => settings)
    await reconcileCodexHooksForLaunch()
    await startup
    expect(readFileSync(systemHooks, 'utf8')).toBe(retired)
    expect(existsSync(runtimeHooks)).toBe(false)
    settings = allSelected
    await startAccount(runtimeHomePath, () => settings)
    expect(readFileSync(runtimeHooks, 'utf8')).toContain(managedScriptFileName('codex'))
  })

  it('mirrors config and prepares history without changing unselected pinned hooks', async () => {
    const { runtimeHomePath, runtimeHooks, systemHomePath, systemHooks, retired } = codexHomes()
    writeFileSync(runtimeHooks, retired)
    writeFileSync(join(systemHomePath, 'config.toml'), 'model = "pinned"')
    const history = join(runtimeHomePath, 'history')
    await prepareCodexPinnedLaunchHome(
      {
        getSettings: () => ({ ...getDefaultSettings(testHome), ...admitted }),
        getRuntimeHome: () => ({
          async prepareAccountHistoryForPinnedHome(home) {
            writeFileSync(join(home, 'history'), 'ready')
          }
        }),
        ensureSocketGuard: () => {}
      },
      runtimeHomePath,
      systemHomePath
    )
    expect(readFileSync(join(runtimeHomePath, 'config.toml'), 'utf8')).toContain('model = "pinned"')
    expect(readFileSync(history, 'utf8')).toBe('ready')
    expect(readFileSync(runtimeHooks, 'utf8')).toBe(retired)
    expect(readFileSync(systemHooks, 'utf8')).toBe(retired)
  })

  function configMirror() {
    const { runtimeHomePath, systemHomePath, runtimeHooks } = codexHomes()
    const source = join(systemHomePath, 'config.toml')
    writeFileSync(source, 'model = "one"\n')
    const settings = { ...getDefaultSettings(testHome), ...admitted }
    const launch = createCodexRuntimeHomeLaunchPreparation({
      getSettings: () => settings,
      getRuntimeHome: () => ({
        async prepareForCodexLaunchAsync(_target, _env, options) {
          options?.deferConfigSync?.({ runtimeHomePath, systemHomePath })
          return runtimeHomePath
        }
      })
    })
    return { runtimeHomePath, runtimeHooks, source, launch }
  }

  it('mirrors and reuses unselected account config without a managed script', async () => {
    const { runtimeHomePath, runtimeHooks, source, launch } = configMirror()
    await launch()
    await launch()
    expect(await codexHookService.isConfigPreparationCurrent(runtimeHomePath)).toBe(true)
    writeFileSync(source, 'model = "two"\n')
    expect(await codexHookService.isConfigPreparationCurrent(runtimeHomePath)).toBe(false)
    await launch()
    expect(readFileSync(join(runtimeHomePath, 'config.toml'), 'utf8')).toContain('model = "two"')
    expect(existsSync(runtimeHooks)).toBe(false)
  })

  it('serializes a config-only settings promotion and a project trust grant on the same TOML', async () => {
    const { runtimeHomePath, source, launch } = configMirror()
    await launch()
    writeFileSync(join(runtimeHomePath, 'config.toml'), 'model = "two"\n')
    const gate = suspension()
    mirrorGate = gate
    const mirror = launch()
    await gate.entered
    const grant = runExclusivelyForCodexTrustConfig(source, async () => {
      const beforeGrant = readFileSync(source, 'utf8')
      grantCodexProjectTrust([source], testHome, join(testHome, 'ledger.json'))
      return beforeGrant
    })
    gate.release()
    const [, beforeGrant] = await Promise.all([mirror, grant])
    expect(beforeGrant).toContain('model = "two"')
    const saved = readFileSync(source, 'utf8')
    expect(saved).toContain('model = "two"')
    expect(saved).toContain('trust_level = "trusted"')
  })
})
