#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  accessSync,
  constants,
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { formatManifestYaml } from './adhoc-mac-manifests.mjs'
import { withMinimumSystemVersion } from './gate-mac-update-manifests.mjs'
import { darwinVersionForMacos } from '../../../../src/shared/updater/requirements/macos-darwin-floor.ts'

const require = createRequire(import.meta.url)
const personalBrand = require('../../../../src/shared/app-lifecycle/identity/personal-brand.json')
const {
  readCodesignTeamIdentifier,
  resolveMacKeychainPath,
  resolveMacSigningIdentity,
  resolveMacTeamId
} = require('./macos-signing-identity.cjs')
const {
  macTerminalHostPaths
} = require('../../macos/terminal-host-bundle/macos-terminal-host-bundle.cjs')

export function expectedMacArtifactNames(arch) {
  if (arch !== 'arm64' && arch !== 'x64') {
    throw new Error(`Unsupported macOS architecture: ${arch}`)
  }
  return {
    dmg: personalBrand.macDmgArtifactName.replaceAll('${arch}', arch).replaceAll('${ext}', 'dmg'),
    zip: personalBrand.macZipArtifactName.replaceAll('${arch}', arch).replaceAll('${ext}', 'zip')
  }
}

export async function sha512Base64(filePath) {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
  }
  return hash.digest('base64')
}

export function updateLatestMacManifestForFile(manifest, fileName, { size, sha512 }) {
  if (!Array.isArray(manifest.files)) {
    throw new Error('latest-mac.yml is missing files array')
  }
  let matched = 0
  const files = manifest.files.map((entry) => {
    if (entry.url !== fileName) {
      return entry
    }
    matched += 1
    return { ...entry, size, sha512 }
  })
  if (matched !== 1) {
    throw new Error(`Expected exactly 1 manifest entry for ${fileName}, found ${matched}`)
  }
  return {
    ...manifest,
    files,
    ...(manifest.path === fileName ? { sha512 } : {})
  }
}

export async function verifyLatestMacManifest(
  distDir,
  { arch = 'arm64', expectedVersion = null } = {}
) {
  const manifestPath = join(distDir, 'latest-mac.yml')
  const raw = readFileSync(manifestPath, 'utf8')
  const manifest = parse(raw)
  if (expectedVersion && manifest.version !== expectedVersion) {
    throw new Error(
      `latest-mac.yml version ${String(manifest.version)} does not match expected ${expectedVersion}`
    )
  }
  if (
    typeof manifest.minimumSystemVersion !== 'string' ||
    manifest.minimumSystemVersion.trim().length === 0
  ) {
    throw new Error('latest-mac.yml is missing minimumSystemVersion')
  }
  const { dmg, zip } = expectedMacArtifactNames(arch)
  if (!Array.isArray(manifest.files) || manifest.files.length !== 2) {
    throw new Error(
      `Expected 2 files in single-arch latest-mac.yml (${dmg}, ${zip}), found ${manifest.files?.length ?? 0}`
    )
  }
  for (const name of [zip, dmg]) {
    const entry = manifest.files.find((item) => item.url === name)
    if (!entry) {
      throw new Error(`latest-mac.yml is missing entry for ${name}`)
    }
    const filePath = join(distDir, name)
    if (!existsSync(filePath)) {
      throw new Error(`Missing release artifact: ${filePath}`)
    }
    const actualSize = statSync(filePath).size
    const actualSha512 = await sha512Base64(filePath)
    if (actualSize !== entry.size) {
      throw new Error(`Size mismatch for ${name}: disk=${actualSize}, latest-mac.yml=${entry.size}`)
    }
    if (actualSha512 !== entry.sha512) {
      throw new Error(
        `SHA-512 mismatch for ${name}: disk=${actualSha512}, latest-mac.yml=${entry.sha512}`
      )
    }
    const blockmapPath = `${filePath}.blockmap`
    if (!existsSync(blockmapPath) || statSync(blockmapPath).size <= 0) {
      throw new Error(`Missing or empty blockmap: ${blockmapPath}`)
    }
  }
  if (manifest.path !== zip) {
    throw new Error(`latest-mac.yml path ${String(manifest.path)} does not match ${zip}`)
  }
  const zipEntry = manifest.files.find((item) => item.url === zip)
  if (manifest.sha512 !== zipEntry.sha512) {
    throw new Error('latest-mac.yml top-level sha512 does not match arm64 zip entry')
  }
  return manifest
}

function buildNotarytoolSubmitArgs(targetPath, env = process.env) {
  const args = ['notarytool', 'submit', targetPath, '--wait']
  if (env.APPLE_KEYCHAIN_PROFILE?.trim()) {
    args.push('--keychain-profile', env.APPLE_KEYCHAIN_PROFILE.trim())
    const keychain = env.APPLE_KEYCHAIN?.trim() || env.CSC_KEYCHAIN?.trim()
    if (keychain) {
      args.push('--keychain', keychain)
    }
    return args
  }
  if (
    env.APPLE_ID?.trim() &&
    env.APPLE_APP_SPECIFIC_PASSWORD?.trim() &&
    env.APPLE_TEAM_ID?.trim()
  ) {
    args.push(
      '--apple-id',
      env.APPLE_ID.trim(),
      '--password',
      env.APPLE_APP_SPECIFIC_PASSWORD.trim(),
      '--team-id',
      env.APPLE_TEAM_ID.trim()
    )
    return args
  }
  if (env.APPLE_API_KEY?.trim() && env.APPLE_API_KEY_ID?.trim() && env.APPLE_API_ISSUER?.trim()) {
    args.push(
      '--key',
      env.APPLE_API_KEY.trim(),
      '--key-id',
      env.APPLE_API_KEY_ID.trim(),
      '--issuer',
      env.APPLE_API_ISSUER.trim()
    )
    return args
  }
  throw new Error('Missing notarytool credentials to notarize DMG')
}

function assertSignedWithTeam(targetPath, expectedTeamId, { deep = false } = {}) {
  const verifyArgs = ['--verify', ...(deep ? ['--deep'] : []), '--strict', targetPath]
  execFileSync('codesign', verifyArgs, { stdio: 'inherit' })
  const info = readCodesignTeamIdentifier(targetPath)
  if (info.signature === 'adhoc' || !info.authority.includes('Developer ID Application:')) {
    throw new Error(
      `Expected Developer ID Application signature on ${targetPath}, got authority="${info.authority}" signature="${info.signature}"`
    )
  }
  if (expectedTeamId && info.teamId !== expectedTeamId) {
    throw new Error(
      `TeamIdentifier mismatch on ${targetPath}: expected ${expectedTeamId}, got ${info.teamId}`
    )
  }
}

function assertGatekeeper(targetPath, type) {
  const args =
    type === 'dmg'
      ? ['-a', '-t', 'open', '--context', 'context:primary-signature', '-vv', targetPath]
      : ['-a', '-t', 'exec', '-vv', targetPath]
  const result = spawnSync('spctl', args, { encoding: 'utf8' })
  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
  if (combined) {
    console.log(combined)
  }
  if (result.status !== 0) {
    throw new Error(`Gatekeeper spctl check failed for ${targetPath} (exit ${result.status})`)
  }
}

async function regenerateBlockmap(dmgPath) {
  const builderRequire = createRequire(require.resolve('electron-builder'))
  const { buildBlockMap } = builderRequire('app-builder-lib/out/targets/blockmap/blockmap')
  return buildBlockMap(dmgPath, 'gzip', `${dmgPath}.blockmap`)
}

export function assertPackagedMacCliLauncher(appPath) {
  const expectedLauncher = join(
    appPath,
    'Contents',
    'Resources',
    'bin',
    personalBrand.cliCommandName
  )
  if (!existsSync(expectedLauncher)) {
    throw new Error(`Missing required packaged macOS CLI launcher: ${expectedLauncher}`)
  }
  try {
    accessSync(expectedLauncher, constants.X_OK)
  } catch {
    throw new Error(`Packaged macOS CLI launcher is not executable: ${expectedLauncher}`)
  }
  const legacyOrcaLauncher = join(appPath, 'Contents', 'Resources', 'bin', 'orca')
  if (personalBrand.cliCommandName !== 'orca' && existsSync(legacyOrcaLauncher)) {
    throw new Error(`Unexpected legacy macOS CLI launcher present: ${legacyOrcaLauncher}`)
  }
}

async function main() {
  const distDir = resolve(process.argv[2] || 'dist')
  const arch = process.argv[3] || 'arm64'
  const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
  const expectedVersion = packageJson.version
  const releaseTag = process.env.RELEASE_TAG?.trim()
  if (releaseTag && releaseTag !== `v${expectedVersion}`) {
    throw new Error(
      `Release tag ${releaseTag} does not match package.json version ${expectedVersion} (expected v${expectedVersion})`
    )
  }

  const appDir = arch === 'arm64' ? join(distDir, 'mac-arm64') : join(distDir, 'mac')
  const appPath = join(appDir, `${personalBrand.productName}.app`)
  const { dmg, zip } = expectedMacArtifactNames(arch)
  const dmgPath = join(distDir, dmg)
  const zipPath = join(distDir, zip)
  const manifestPath = join(distDir, 'latest-mac.yml')
  const expectedTeamId = resolveMacTeamId(process.env)
  const keychainFile = resolveMacKeychainPath(null, process.env)

  for (const requiredPath of [appPath, dmgPath, zipPath, manifestPath]) {
    if (!existsSync(requiredPath)) {
      throw new Error(`Missing expected macOS build output: ${requiredPath}`)
    }
  }

  console.log('[finalize-mac-release] Verifying app bundle and nested helper signatures...')
  assertPackagedMacCliLauncher(appPath)
  assertSignedWithTeam(appPath, expectedTeamId, { deep: true })
  const requiredNestedApps = [
    join(appPath, 'Contents', 'Resources', 'Sunshine Menu Bar.app'),
    macTerminalHostPaths(appPath).bundle
  ]
  for (const nested of requiredNestedApps) {
    if (!existsSync(nested)) {
      throw new Error(`Missing required nested macOS app bundle: ${nested}`)
    }
    assertSignedWithTeam(nested, expectedTeamId, { deep: true })
  }
  const requiredStandaloneHelpers = [
    join(appPath, 'Contents', 'MacOS', 'orca-notification-status'),
    join(appPath, 'Contents', 'MacOS', 'orca-keyboard-layout'),
    join(appPath, 'Contents', 'MacOS', 'orca-process-footprint'),
    join(appPath, 'Contents', 'MacOS', 'orca-socket-owner'),
    join(appPath, 'Contents', 'MacOS', 'orca-provider-exec')
  ]
  for (const helper of requiredStandaloneHelpers) {
    if (!existsSync(helper)) {
      throw new Error(`Missing required nested macOS helper binary: ${helper}`)
    }
    assertSignedWithTeam(helper, expectedTeamId, { deep: false })
  }
  execFileSync('xcrun', ['stapler', 'validate', appPath], { stdio: 'inherit' })
  assertGatekeeper(appPath, 'app')

  console.log(`[finalize-mac-release] Signing, notarizing, and stapling ${dmg}...`)
  // Ensure DMG carries a timestamped Developer ID signature before submitting to Apple notarytool.
  const dmgInfo = readCodesignTeamIdentifier(dmgPath)
  if (!dmgInfo.authority.includes('Developer ID Application:')) {
    const dmgIdentity = resolveMacSigningIdentity({
      explicitIdentity: process.env.CSC_NAME ?? '',
      keychainFile,
      isMacRelease: true,
      expectedTeamId
    })
    const signArgs = ['--force', '--sign', dmgIdentity, '--timestamp']
    if (keychainFile) {
      signArgs.push('--keychain', keychainFile)
    }
    signArgs.push(dmgPath)
    execFileSync('codesign', signArgs, { stdio: 'inherit' })
  }
  assertSignedWithTeam(dmgPath, expectedTeamId)

  execFileSync('xcrun', buildNotarytoolSubmitArgs(dmgPath, process.env), { stdio: 'inherit' })
  execFileSync('xcrun', ['stapler', 'staple', dmgPath], { stdio: 'inherit' })
  execFileSync('xcrun', ['stapler', 'validate', dmgPath], { stdio: 'inherit' })
  assertSignedWithTeam(dmgPath, expectedTeamId)
  assertGatekeeper(dmgPath, 'dmg')

  console.log('[finalize-mac-release] Regenerating DMG blockmap and syncing latest-mac.yml...')
  const dmgUpdateInfo = await regenerateBlockmap(dmgPath)
  const macosVersion = execFileSync(
    'plutil',
    ['-extract', 'LSMinimumSystemVersion', 'raw', join(appPath, 'Contents', 'Info.plist')],
    { encoding: 'utf8' }
  ).trim()
  const darwinFloor = darwinVersionForMacos(macosVersion)
  const parsedManifest = parse(readFileSync(manifestPath, 'utf8'))
  const updatedManifest = updateLatestMacManifestForFile(parsedManifest, dmg, {
    size: dmgUpdateInfo.size,
    sha512: dmgUpdateInfo.sha512
  })
  const stampedYaml = withMinimumSystemVersion(
    `${formatManifestYaml(updatedManifest)}\n`,
    darwinFloor
  )
  writeFileSync(manifestPath, stampedYaml, 'utf8')

  await verifyLatestMacManifest(distDir, { arch, expectedVersion })
  console.log(
    `[finalize-mac-release] Verified ${expectedVersion} (${arch}): ${dmg}, ${zip}, blockmaps, latest-mac.yml (minimumSystemVersion=${darwinFloor})`
  )
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((error) => {
    console.error('[finalize-mac-release] FAILED:', error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
