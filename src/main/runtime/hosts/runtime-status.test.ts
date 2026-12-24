import { afterEach, describe, expect, it, vi } from 'vitest'
import * as gitBash from '../../pty/shell-startup/git-bash'
import { MCP_SERVERS_RUNTIME_CAPABILITY } from '../../../shared/mcp-servers/mcp-servers'
import { ORCA_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY } from '../../../shared/orca-account-runtime-capabilities'
import { REMOTE_RUNTIME_SHARED_CONTROL_CAPABILITY } from '../../../shared/remote-runtime/protocol/host-runtime-capabilities'
import { installOrcaServerSignIn } from '../../orca-profiles/orca-server-sign-in-slot'
import { setRuntimeDesktopSurface } from '../construction/runtime-desktop-surface'
import { OrcaRuntimeService } from '../orca-runtime'

const savedEnv = {
  ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL: process.env.ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL
}

const originalPlatform = process.platform

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  gitBash.setGitBashAvailabilityCacheForTests(null)
  vi.restoreAllMocks()
  setRuntimeDesktopSurface(null)
  installOrcaServerSignIn(null)
  if (savedEnv.ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL === undefined) {
    delete process.env.ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL
  } else {
    process.env.ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL =
      savedEnv.ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL
  }
})

describe('OrcaRuntimeWithGetStatus capability cache', () => {
  it('reuses cached capabilities when unchanged and matches a fresh runtime across capability toggles', () => {
    const runtime = new OrcaRuntimeService(null)

    const assertMatchesFresh = () => {
      const fresh = new OrcaRuntimeService(null)
      expect(runtime.getStatus().capabilities).toEqual(fresh.getStatus().capabilities)
    }

    const first = runtime.getStatus().capabilities
    const second = runtime.getStatus().capabilities
    expect(second).toBe(first)
    expect(Object.isFrozen(first)).toBe(true)
    expect(first).toContain(MCP_SERVERS_RUNTIME_CAPABILITY)
    assertMatchesFresh()

    process.env.ORCA_E2E_DISABLE_RUNTIME_SHARED_CONTROL = '1'
    expect(runtime.getStatus().capabilities).not.toContain(REMOTE_RUNTIME_SHARED_CONTROL_CAPABILITY)
    assertMatchesFresh()

    installOrcaServerSignIn(() => Promise.reject(new Error('unused')))
    expect(runtime.getStatus().capabilities).toContain(
      ORCA_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY
    )
    assertMatchesFresh()
  })

  it('reports powershell.exe and gitBashAvailable=false on Windows when saved git-bash is missing', () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    gitBash.setGitBashAvailabilityCacheForTests(false)
    const store = {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getStatus() only reads terminalWindowsShell and floatingTerminalEnabled from getSettings().
      getSettings: () => ({ terminalWindowsShell: 'git-bash' }) as never
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getStatus() only calls store.getSettings() on the injected RuntimeStore.
    const runtime = new OrcaRuntimeService(store as never)

    const status = runtime.getStatus()
    expect(status.terminalWindowsShell).toBe('powershell.exe')
    expect(status.gitBashAvailable).toBe(false)
  })
})

it('shares a lazy update service and advertises only supported host owners', () => {
  const runtime = new OrcaRuntimeService(null)
  expect(runtime.agentCliAutoUpdate()).toBe(runtime.agentCliAutoUpdate())
  const advertised = () => runtime.getStatus().capabilities?.includes('agent-cli-auto-update.v1')
  try {
    vi.stubEnv('ORCA_DESKTOP_CORE_OWNER', 'main')
    for (const platform of ['win32', 'linux', 'darwin']) {
      Object.defineProperty(process, 'platform', { value: platform, configurable: true })
      expect(advertised()).toBe(platform !== 'win32')
    }
    vi.stubEnv('ORCA_DESKTOP_CORE_OWNER', 'backend')
    expect(advertised()).toBe(false)
  } finally {
    vi.unstubAllEnvs()
  }
})
