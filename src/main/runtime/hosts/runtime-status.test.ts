import { afterEach, describe, expect, it, vi } from 'vitest'
import * as gitBash from '../../pty/shell-startup/git-bash'
import { DESKTOP_BROWSER_BRIDGE_RUNTIME_CAPABILITY } from '../../../shared/browser/client-hosting/desktop-browser-bridge-protocol'
import { ORCA_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY } from '../../../shared/orca-account-runtime-capabilities'
import { setDesktopBrowserBridgeHostEnabled } from '../desktop-browser-bridge/desktop-browser-bridge-registry'
import { OrcaRuntimeService } from '../orca-runtime'

const originalPlatform = process.platform

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  gitBash.setGitBashAvailabilityCacheForTests(null)
  vi.restoreAllMocks()
})

describe('OrcaRuntimeWithGetStatus capability cache', () => {
  it('keeps account, browser and MCP services outside the local runtime even with legacy browser support', () => {
    const runtime = new OrcaRuntimeService(null)
    const before = runtime.getStatus().capabilities
    expect(Object.isFrozen(before)).toBe(true)
    try {
      setDesktopBrowserBridgeHostEnabled(true)
      const capabilities = runtime.getStatus().capabilities
      expect(capabilities).toBe(before)
      for (const name of [
        'mcp-servers.v1',
        'browser.clientHost.v1',
        'browser.clientHost.profileSwitch.v1',
        'browser.floating-workspace.v1',
        'agent-cli-auto-update.v1',
        'connectors.sign-in-on-phone.v1',
        DESKTOP_BROWSER_BRIDGE_RUNTIME_CAPABILITY,
        ORCA_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY
      ]) {
        expect(capabilities).not.toContain(name)
      }
    } finally {
      setDesktopBrowserBridgeHostEnabled(false)
    }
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
