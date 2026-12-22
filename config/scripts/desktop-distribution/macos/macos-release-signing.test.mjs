import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveBuildSourceCommit } from '../../build-identity/build-source-commit.mjs'
import { buildMacLocalElectronBuilderArgs, buildMacLocalEnv } from './build-mac-local.mjs'
import { validateMacosReleaseEnv } from './verify-macos-release-env.mjs'
import {
  expectedMacArtifactNames,
  updateLatestMacManifestForFile,
  verifyLatestMacManifest
} from './finalize-mac-release-artifacts.mjs'
import { formatManifestYaml } from './adhoc-mac-manifests.mjs'
import { resolveComputerHelperSigningPlan } from '../../native-build/macos/build-computer-macos.mjs'

const require = createRequire(import.meta.url)
const {
  buildMacCodesignArgs,
  resolveMacKeychainPath,
  resolveMacSigningIdentity,
  resolveMacTeamId,
  selectMacSigningIdentityFromOutput
} = require('./macos-signing-identity.cjs')

describe('verify-macos-release-env', () => {
  it('accepts Kiln temporary keychain + notarytool keychain profile credentials', () => {
    const result = validateMacosReleaseEnv({
      CSC_KEYCHAIN: '/tmp/kiln-job.keychain-db',
      APPLE_KEYCHAIN: '/tmp/kiln-job.keychain-db',
      APPLE_KEYCHAIN_PROFILE: 'sunshine-notary',
      APPLE_TEAM_ID: 'TEAM123456'
    })
    expect(result).toEqual({
      ok: true,
      signingMode: 'keychain',
      notarizationMode: 'keychain-profile',
      errors: []
    })
  })

  it('keeps legacy CSC_LINK + APPLE_ID notarization mode working', () => {
    const result = validateMacosReleaseEnv({
      CSC_LINK: 'base64-p12',
      CSC_KEY_PASSWORD: 'secret',
      APPLE_ID: 'dev@example.com',
      APPLE_APP_SPECIFIC_PASSWORD: 'app-password',
      APPLE_TEAM_ID: 'TEAM123456'
    })
    expect(result).toEqual({
      ok: true,
      signingMode: 'csc-link',
      notarizationMode: 'apple-id',
      errors: []
    })
  })

  it('rejects APPLE_ID without APPLE_APP_SPECIFIC_PASSWORD even when APPLE_KEYCHAIN_PROFILE is set', () => {
    const result = validateMacosReleaseEnv({
      CSC_KEYCHAIN: '/tmp/kiln-job.keychain-db',
      APPLE_KEYCHAIN_PROFILE: 'sunshine-notary',
      APPLE_ID: 'dev@example.com',
      APPLE_TEAM_ID: 'TEAM123456'
    })
    expect(result.ok).toBe(false)
    expect(result.errors.some((entry) => entry.includes('APPLE_KEYCHAIN_PROFILE'))).toBe(true)
  })

  it('fails closed when signing or notarization credentials are absent', () => {
    const result = validateMacosReleaseEnv({})
    expect(result.ok).toBe(false)
    expect(result.errors.length).toBeGreaterThanOrEqual(2)
  })
})

describe('macos-signing-identity', () => {
  const sampleIdentities = [
    '  1) AAAA "Apple Development: Dev User (LOCAL12345)"',
    '  2) BBBB "Developer ID Application: Other Org (OTHER99999)"',
    '  3) CCCC "Developer ID Application: Target Owner (TEAM123456)"',
    '     3 valid identities found'
  ].join('\n')

  it('selects Developer ID Application matching expected team ID during release', () => {
    expect(
      selectMacSigningIdentityFromOutput(sampleIdentities, {
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toBe('Developer ID Application: Target Owner (TEAM123456)')
  })

  it('returns null on release when only Apple Development or wrong team exists', () => {
    expect(
      selectMacSigningIdentityFromOutput(sampleIdentities, {
        isMacRelease: true,
        expectedTeamId: 'MISSING999'
      })
    ).toBeNull()
    expect(
      selectMacSigningIdentityFromOutput('  1) AAAA "Apple Development: Dev User (TEAM123456)"', {
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toBeNull()
    expect(
      selectMacSigningIdentityFromOutput('  1) AAAA "Apple Distribution: Dev User (TEAM123456)"', {
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toBeNull()
  })

  it('rejects explicit non-Developer-ID and wrong-team identities during release', () => {
    const hashIdentities = [
      '  1) 1111111111111111111111111111111111111111 "Apple Development: Dev User (TEAM123456)"',
      '  2) 2222222222222222222222222222222222222222 "Developer ID Application: Target Owner (TEAM123456)"',
      '     2 valid identities found'
    ].join('\n')

    expect(() =>
      resolveMacSigningIdentity({
        explicitIdentity: 'Apple Distribution: Target Owner (TEAM123456)',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toThrow(/non-Developer-ID/i)
    expect(() =>
      resolveMacSigningIdentity({
        explicitIdentity: 'Apple Development: Dev User (TEAM123456)',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toThrow(/non-Developer-ID/i)
    expect(() =>
      resolveMacSigningIdentity({
        explicitIdentity: 'Developer ID Application: Other Org (OTHER99999)',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toThrow(/expected team TEAM123456/i)
    expect(() =>
      resolveMacSigningIdentity({
        explicitIdentity: '1111111111111111111111111111111111111111',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456',
        securityOutput: hashIdentities
      })
    ).toThrow(/not a matching Developer ID Application/i)
    expect(
      resolveMacSigningIdentity({
        explicitIdentity: '2222222222222222222222222222222222222222',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456',
        securityOutput: hashIdentities
      })
    ).toBe('2222222222222222222222222222222222222222')
    expect(
      resolveMacSigningIdentity({
        explicitIdentity: 'Developer ID Application: Target Owner (TEAM123456)',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456'
      })
    ).toBe('Developer ID Application: Target Owner (TEAM123456)')
    expect(
      resolveMacSigningIdentity({
        explicitIdentity: 'Target Owner (TEAM123456)',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456',
        securityOutput: hashIdentities
      })
    ).toBe('Developer ID Application: Target Owner (TEAM123456)')
    expect(() =>
      resolveMacSigningIdentity({
        explicitIdentity: 'Dev User (TEAM123456)',
        isMacRelease: true,
        expectedTeamId: 'TEAM123456',
        securityOutput: hashIdentities
      })
    ).toThrow(/No Developer ID Application signing identity matching/i)
  })

  it('isolates local builds from cloud release env and defers CSC_LINK helper signing until afterPack', () => {
    const cloudEnv = {
      PATH: '/usr/bin:/bin',
      CSC_LINK: 'base64-p12',
      CSC_KEY_PASSWORD: 'secret',
      CSC_KEYCHAIN: '/fixture/release.keychain-db',
      CSC_NAME: 'Cloud Owner (CLOUD99999)',
      KILN_KEYCHAIN: '/fixture/release.keychain-db',
      APPLE_KEYCHAIN: '/fixture/release.keychain-db',
      APPLE_KEYCHAIN_PROFILE: 'sunshine-notary',
      APPLE_TEAM_ID: 'CLOUD99999',
      ORCA_MAC_RELEASE: '1',
      ORCA_LOCAL_SIGN_IDENTITY: 'Developer ID Application: Local Dev (LOCAL12345)'
    }
    const localEnv = buildMacLocalEnv(cloudEnv, { commit: 'abc1234', version: '1.4.214-local.1.abc1234' })
    expect(localEnv.CSC_LINK).toBeUndefined()
    expect(localEnv.CSC_KEYCHAIN).toBeUndefined()
    expect(localEnv.KILN_KEYCHAIN).toBeUndefined()
    expect(localEnv.APPLE_KEYCHAIN_PROFILE).toBeUndefined()
    expect(localEnv.ORCA_MAC_RELEASE).toBeUndefined()
    expect(localEnv.CSC_NAME).toBe('Local Dev (LOCAL12345)')
    expect(buildMacLocalElectronBuilderArgs({ extraArgs: ['--with-prep', '--arm64'] })).not.toContain(
      '--with-prep'
    )

    const adhocLocalEnv = buildMacLocalEnv({ ...cloudEnv, ORCA_LOCAL_SIGN_IDENTITY: '-' })
    expect(adhocLocalEnv.CSC_NAME).toBeUndefined()
    expect(adhocLocalEnv.CSC_IDENTITY_AUTO_DISCOVERY).toBe('false')

    const localPlanAfterSanitize = resolveComputerHelperSigningPlan(localEnv, {
      targetPath: '/tmp/Helper.app',
      securityOutput: '     0 valid identities found\n'
    })
    expect(localPlanAfterSanitize.isMacRelease).toBe(false)
    expect(localPlanAfterSanitize.keychainFile).toBeNull()
    expect(localPlanAfterSanitize.identity).toBe('Developer ID Application: Local Dev (LOCAL12345)')
    expect(localPlanAfterSanitize.args).not.toContain('--keychain')

    const localPlan = resolveComputerHelperSigningPlan(
      {
        CSC_KEYCHAIN: '/fixture/release.keychain-db',
        CSC_NAME: 'Cloud Owner (CLOUD99999)'
      },
      { targetPath: '/tmp/Helper.app', securityOutput: '     0 valid identities found\n' }
    )
    expect(localPlan.keychainFile).toBeNull()
    expect(localPlan.identity).toBe('-')
    expect(localPlan.args).not.toContain('--keychain')

    const deferredCscLinkPlan = resolveComputerHelperSigningPlan(
      {
        ORCA_MAC_RELEASE: '1',
        CSC_LINK: 'base64-p12',
        CSC_KEY_PASSWORD: 'secret',
        APPLE_TEAM_ID: 'TEAM123456'
      },
      { targetPath: '/tmp/Helper.app', securityOutput: '     0 valid identities found\n' }
    )
    expect(deferredCscLinkPlan.deferredToAfterPack).toBe(true)
    expect(deferredCscLinkPlan.identity).toBe('-')
    expect(deferredCscLinkPlan.args).not.toContain('--entitlements')

    const deferredQualifierPlan = resolveComputerHelperSigningPlan(
      {
        ORCA_MAC_RELEASE: '1',
        CSC_LINK: 'base64-p12',
        CSC_KEY_PASSWORD: 'secret',
        CSC_NAME: 'Fixture (TEAM123456)',
        APPLE_TEAM_ID: 'TEAM123456'
      },
      { targetPath: '/tmp/Helper.app', securityOutput: '     0 valid identities found\n' }
    )
    expect(deferredQualifierPlan.deferredToAfterPack).toBe(true)
    expect(deferredQualifierPlan.identity).toBe('-')

    const deferredHashPlan = resolveComputerHelperSigningPlan(
      {
        ORCA_MAC_RELEASE: '1',
        CSC_LINK: 'base64-p12',
        CSC_KEY_PASSWORD: 'secret',
        CSC_NAME: '2222222222222222222222222222222222222222',
        APPLE_TEAM_ID: 'TEAM123456'
      },
      { targetPath: '/tmp/Helper.app', securityOutput: '     0 valid identities found\n' }
    )
    expect(deferredHashPlan.deferredToAfterPack).toBe(true)
    expect(deferredHashPlan.identity).toBe('-')

    expect(() =>
      resolveComputerHelperSigningPlan(
        {
          ORCA_MAC_RELEASE: '1',
          CSC_LINK: 'base64-p12',
          CSC_KEY_PASSWORD: 'secret',
          CSC_NAME: 'Fixture (OTHER99999)',
          APPLE_TEAM_ID: 'TEAM123456'
        },
        { targetPath: '/tmp/Helper.app', securityOutput: '     0 valid identities found\n' }
      )
    ).toThrow(/expected team TEAM123456/i)

    expect(() =>
      resolveComputerHelperSigningPlan(
        {
          ORCA_MAC_RELEASE: '1',
          CSC_KEYCHAIN: '/tmp/kiln.keychain-db',
          APPLE_TEAM_ID: 'TEAM123456'
        },
        { targetPath: '/tmp/Helper.app', securityOutput: '     0 valid identities found\n' }
      )
    ).toThrow(/Missing Developer ID Application/i)
  })

  it('forbids ad-hoc fallback during release builds and appends --keychain when set', () => {
    expect(() =>
      resolveMacSigningIdentity({ explicitIdentity: '-', isMacRelease: true })
    ).toThrow(/ad-hoc/i)
    expect(() =>
      buildMacCodesignArgs({ identity: '-', targetPath: '/tmp/a.app', isMacRelease: true })
    ).toThrow(/ad-hoc/i)

    const args = buildMacCodesignArgs({
      identity: 'Developer ID Application: Target Owner (TEAM123456)',
      targetPath: '/tmp/Sunshine.app',
      isMacRelease: true,
      keychainFile: '/tmp/kiln.keychain-db',
      entitlements: '/tmp/entitlements.plist',
      deep: true
    })
    expect(args).toEqual([
      '--force',
      '--deep',
      '--sign',
      'Developer ID Application: Target Owner (TEAM123456)',
      '--keychain',
      '/tmp/kiln.keychain-db',
      '--options',
      'runtime',
      '--timestamp',
      '--entitlements',
      '/tmp/entitlements.plist',
      '/tmp/Sunshine.app'
    ])
    expect(resolveMacKeychainPath(null, { CSC_KEYCHAIN: '/tmp/k.keychain-db' })).toBe(
      '/tmp/k.keychain-db'
    )
    expect(resolveMacTeamId({ APPLE_TEAM_ID: 'TEAM123456' })).toBe('TEAM123456')
  })
})

describe('finalize-mac-release-artifacts', () => {
  it('updates DMG metadata in latest-mac.yml and verifies exact sizes and SHA-512 digests', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-mac-manifest-'))
    try {
      const { dmg, zip } = expectedMacArtifactNames('arm64')
      const zipBytes = Buffer.from('zip-payload')
      const dmgBytes = Buffer.from('stapled-dmg-payload')
      const zipSha = createHash('sha512').update(zipBytes).digest('base64')
      const dmgSha = createHash('sha512').update(dmgBytes).digest('base64')

      writeFileSync(join(dir, zip), zipBytes)
      writeFileSync(join(dir, `${zip}.blockmap`), Buffer.from('zip-blockmap'))
      writeFileSync(join(dir, dmg), dmgBytes)
      writeFileSync(join(dir, `${dmg}.blockmap`), Buffer.from('dmg-blockmap'))

      const updated = updateLatestMacManifestForFile(
        {
          version: '1.4.214',
          files: [
            { url: zip, sha512: zipSha, size: zipBytes.length },
            { url: dmg, sha512: 'stale-sha', size: 1 }
          ],
          path: zip,
          sha512: zipSha,
          minimumSystemVersion: '22.5.0'
        },
        dmg,
        { size: dmgBytes.length, sha512: dmgSha }
      )
      writeFileSync(join(dir, 'latest-mac.yml'), `${formatManifestYaml(updated)}\n`, 'utf8')

      const verified = await verifyLatestMacManifest(dir, {
        arch: 'arm64',
        expectedVersion: '1.4.214'
      })
      expect(verified.files).toHaveLength(2)
      expect(verified.files.find((entry) => entry.url === dmg)?.sha512).toBe(dmgSha)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('resolves full build commit from ORCA_BUILD_COMMIT without requiring .git', () => {
    expect(
      resolveBuildSourceCommit({
        ORCA_BUILD_COMMIT: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01'
      })
    ).toBe('abcdef0123456789abcdef0123456789abcdef01')
    expect(() => resolveBuildSourceCommit({ ORCA_BUILD_COMMIT: 'short-sha' })).toThrow(
      /not a full commit hash/i
    )
  })
})
