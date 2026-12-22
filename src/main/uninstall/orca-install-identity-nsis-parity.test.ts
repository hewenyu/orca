import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PERSONAL_BRAND } from '../../shared/app-lifecycle/identity/personal-brand'
import { resolveOrcaInstallIdentity } from './orca-install-identity'

const REPO_ROOT = resolve(__dirname, '../../..')

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8')
}

describe('orca-install-identity and NSIS uninstall parity', () => {
  it('keeps NSIS sibling detection and preflight hook guard aligned with Windows coexistence rules', () => {
    const otherCheckNsh = readRepoFile('config/nsis/orca-other-install-check.nsh')
    const installerHooksNsh = readRepoFile('config/nsis/orca-installer-hooks.nsh')
    const preflightTs = readRepoFile(
      'src/main/startup/uninstall/agent-hooks-uninstall-preflight.ts'
    )

    expect(otherCheckNsh).toContain(
      '!insertmacro ORCA_CHECK_ONE_REGISTRATION ${ORCA_OTHER_INSTALL_HKCU} HKCU ${OUT}'
    )
    expect(otherCheckNsh).toContain(
      '!insertmacro ORCA_CHECK_ONE_REGISTRATION ${ORCA_OTHER_INSTALL_HKLM} HKLM ${OUT}'
    )
    expect(otherCheckNsh).toContain('${FileExists} "$R5\\${APP_EXECUTABLE_FILENAME}"')

    expect(installerHooksNsh).toContain('!include "${__FILEDIR__}\\orca-other-install-check.nsh"')
    expect(installerHooksNsh).toContain('!insertmacro ORCA_OTHER_INSTALL_STATE $1')
    expect(installerHooksNsh).toContain('--orca-uninstall-remove-agent-hooks')
    expect(installerHooksNsh).toContain(
      `RMDir /r "$LOCALAPPDATA\\${PERSONAL_BRAND.windowsLocalHostRootName}\\daemon-host"`
    )

    expect(preflightTs).toContain('resolveOrcaInstallIdentity')
    expect(preflightTs).toContain('if (installIdentity.otherOrcaBuildName)')
  })

  it('detects both sibling Orca Personal and side-by-side upstream Orca installs across Windows roots', async () => {
    const env: NodeJS.ProcessEnv = {
      LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local',
      ProgramFiles: 'C:\\Program Files'
    }
    const perUserPersonalExe = `C:\\Users\\dev\\AppData\\Local\\Programs\\${PERSONAL_BRAND.productName}\\${PERSONAL_BRAND.windowsExecutableName}.exe`
    const perMachinePersonalExe = `C:\\Program Files\\${PERSONAL_BRAND.productName}\\${PERSONAL_BRAND.windowsExecutableName}.exe`
    const perUserUpstreamExe = 'C:\\Users\\dev\\AppData\\Local\\Programs\\Orca\\Orca.exe'
    const perMachineUpstreamExe = 'C:\\Program Files\\Orca\\Orca.exe'

    const resolveWithPresent = (present: readonly string[], exePath = perUserPersonalExe) => {
      const normalized = new Set(present.map((entry) => entry.toLowerCase()))
      return resolveOrcaInstallIdentity({
        platform: 'win32',
        isPackaged: true,
        exePath,
        homeDir: 'C:\\Users\\dev',
        env,
        linuxPackageType: null,
        exists: async (candidate) => normalized.has(candidate.toLowerCase())
      })
    }

    const withSiblingPersonal = await resolveWithPresent([
      perUserPersonalExe,
      perMachinePersonalExe
    ])
    expect(withSiblingPersonal.otherOrcaBuildName).toContain(PERSONAL_BRAND.productName)

    const withPerUserUpstream = await resolveWithPresent([perUserPersonalExe, perUserUpstreamExe])
    expect(withPerUserUpstream.otherOrcaBuildName).toContain('Orca')

    const withPerMachineUpstream = await resolveWithPresent([
      perUserPersonalExe,
      perMachineUpstreamExe
    ])
    expect(withPerMachineUpstream.otherOrcaBuildName).toContain('Orca')

    const soleInstall = await resolveWithPresent([perUserPersonalExe])
    expect(soleInstall.otherOrcaBuildName).toBeNull()
  })

  it('never reports mac-homebrew for /Applications/Orca Personal.app and detects side-by-side upstream Orca.app', async () => {
    const ownBundle = `/Applications/${PERSONAL_BRAND.productName}.app`
    const upstreamBundle = '/Applications/Orca.app'
    const presentPaths = new Set([
      '/opt/homebrew/Caskroom/orca',
      '/usr/local/Caskroom/orca',
      `/opt/homebrew/Caskroom/${PERSONAL_BRAND.cliCommandName}`
    ])

    const identity = await resolveOrcaInstallIdentity({
      platform: 'darwin',
      isPackaged: true,
      exePath: `${ownBundle}/Contents/MacOS/${PERSONAL_BRAND.productName}`,
      homeDir: '/Users/dev',
      env: {},
      linuxPackageType: null,
      exists: async (candidate) => presentPaths.has(candidate),
      listDir: async (dir) =>
        dir === '/Applications' ? [`${PERSONAL_BRAND.productName}.app`, 'Orca.app'] : [],
      readText: async (path) =>
        path === `${upstreamBundle}/Contents/Info.plist`
          ? '<plist><dict><key>CFBundleIdentifier</key><string>com.stablyai.orca</string></dict></plist>'
          : null
    })

    expect(identity.installKind).toBe('mac-app')
    expect(identity.removeAppCommand).toBeNull()
    expect(identity.otherOrcaBuildName).toBe('Orca')
  })
})
