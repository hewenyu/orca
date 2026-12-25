#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { computeOrcadFullVersion } from '../../config/scripts/orcad-distribution/server-bundle/orcad-artifact-version.mjs'
import { validateMacosReleaseEnv } from '../../config/scripts/desktop-distribution/macos/verify-macos-release-env.mjs'
import { orcadAgentBrowserNativeName } from '../../src/shared/remote-runtime/orcad-distribution/orcad-agent-browser-name.ts'
import { ORCAD_VERSION_FILENAME } from '../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'
import { dist, releaseInfo } from './release-info.mjs'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '../..')
const brand = require('../../src/shared/app-lifecycle/identity/personal-brand.json')
const {
  readCodesignTeamIdentifier,
  resolveMacKeychainPath,
  resolveMacSigningIdentity,
  resolveMacTeamId,
  runCodesign
} = require('../../config/scripts/desktop-distribution/macos/macos-signing-identity.cjs')

const MACH_O_MAGICS = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'])

export function isRegularMachOFile(filePath) {
  const stat = lstatSync(filePath, { throwIfNoEntry: false })
  if (!stat?.isFile()) {
    return false
  }
  const fd = openSync(filePath, 'r')
  try {
    const header = Buffer.alloc(4)
    return readSync(fd, header, 0, 4, 0) === 4 && MACH_O_MAGICS.has(header.toString('hex'))
  } finally {
    closeSync(fd)
  }
}

export function collectNestedMachOFiles(appPath, mainExecutableName) {
  const mainRelPath = `Contents/MacOS/${mainExecutableName}`
  const found = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name)
      const stat = lstatSync(fullPath)
      if (stat.isSymbolicLink()) {
        continue
      }
      if (stat.isDirectory()) {
        walk(fullPath)
      } else if (stat.isFile()) {
        const rel = relative(appPath, fullPath).split(sep).join('/')
        if (rel !== mainRelPath && isRegularMachOFile(fullPath)) {
          found.push(fullPath)
        }
      }
    }
  }
  walk(appPath)
  return found.sort((a, b) => {
    const depthDiff = b.split(sep).length - a.split(sep).length
    return depthDiff !== 0 ? depthDiff : a.localeCompare(b)
  })
}

export function needsJitEntitlements(filePath, appPath) {
  const rel = relative(appPath, filePath).split(sep).join('/')
  return (
    rel === 'Contents/MacOS/sunshine-ui' ||
    (rel.startsWith('Contents/Resources/out/runtimes/node-') && basename(filePath) === 'node')
  )
}

export function buildNotarytoolSubmitArgs(targetPath, env = process.env) {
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
  throw new Error('Missing notarytool credentials for macOS release notarization')
}

function assertDeveloperIdSignature(targetPath, expectedTeamId, { deep = false } = {}) {
  execFileSync('codesign', ['--verify', ...(deep ? ['--deep'] : []), '--strict', targetPath], {
    stdio: 'inherit'
  })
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

export function assertNoGetTaskAllow(binaryPath) {
  const result = spawnSync('codesign', ['-d', '--entitlements', '-', '--xml', binaryPath], {
    encoding: 'utf8'
  })
  if (result.error || result.status !== 0) {
    throw new Error(
      `Failed to read entitlements for ${binaryPath}: ${result.error?.message ?? (result.stderr || result.stdout || `exit ${result.status}`).trim()}`
    )
  }
  const xml = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
  if (xml.includes('com.apple.security.get-task-allow')) {
    throw new Error(`Forbidden get-task-allow entitlement remained on ${binaryPath}`)
  }
}

export async function verifyPackagedDaemonHealth(appPath) {
  const daemonBin = join(appPath, 'Contents/Resources/v2/bin/sunshine-headless-daemon')
  const probeHome = mkdtempSync(join(tmpdir(), 'sunshine-dmg-health-'))
  const profileDir = join(probeHome, '.sunshine-v2')
  const child = spawn(daemonBin, [], {
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: probeHome,
      ORCA_USER_DATA: profileDir,
      ORCA_BACKGROUND_LAUNCH: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000)
  })
  child.stdout.resume()
  const closed = once(child, 'close')
  try {
    const metaPath = join(profileDir, 'orca-runtime.json')
    const deadline = Date.now() + 30_000
    while (!existsSync(metaPath)) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(
          `Packaged daemon exited early (code=${child.exitCode}, signal=${child.signalCode}): ${stderr}`
        )
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for packaged daemon runtime file: ${stderr}`)
      }
      await delay(100)
    }
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
    const endpoint = meta.transports?.find((t) => t.kind === 'websocket')?.endpoint
    if (!endpoint || !meta.authToken) {
      throw new Error('Packaged daemon runtime metadata missing websocket endpoint or authToken')
    }
    const healthUrl = `${endpoint.replace('ws:', 'http:')}/local-health`
    const response = await fetch(healthUrl, {
      headers: { Authorization: `Bearer ${meta.authToken}` },
      signal: AbortSignal.timeout(5_000)
    })
    if (response.status !== 200) {
      throw new Error(`Packaged daemon /local-health returned HTTP ${response.status}: ${stderr}`)
    }
    const body = await response.json()
    if (body.pid !== meta.pid) {
      throw new Error(`Packaged daemon PID mismatch: health=${body.pid} runtime=${meta.pid}`)
    }
    console.log(`[release-macos] Verified packaged daemon /local-health HTTP 200 (pid=${body.pid})`)
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM')
      await Promise.race([closed, delay(5_000)])
    }
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await closed
    }
    rmSync(probeHome, { recursive: true, force: true, maxRetries: 3 })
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

function submitNotaryAndStaple(submitPath, stapleTargetPath, env) {
  const result = spawnSync('xcrun', buildNotarytoolSubmitArgs(submitPath, env), {
    encoding: 'utf8'
  })
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
  if (output) {
    console.log(output)
  }
  if (result.status !== 0) {
    const idMatch = output.match(/\bid:\s*([0-9a-f-]{36})\b/i)
    if (idMatch?.[1] && env.APPLE_KEYCHAIN_PROFILE?.trim()) {
      const logArgs = [
        'notarytool',
        'log',
        idMatch[1],
        '--keychain-profile',
        env.APPLE_KEYCHAIN_PROFILE.trim()
      ]
      const kc = env.APPLE_KEYCHAIN?.trim() || env.CSC_KEYCHAIN?.trim()
      if (kc) {
        logArgs.push('--keychain', kc)
      }
      spawnSync('xcrun', logArgs, { stdio: 'inherit' })
    }
    throw new Error(`notarytool submit failed for ${submitPath} (exit ${result.status})`)
  }
  execFileSync('xcrun', ['stapler', 'staple', stapleTargetPath], { stdio: 'inherit' })
  execFileSync('xcrun', ['stapler', 'validate', stapleTargetPath], { stdio: 'inherit' })
}

export async function finalizeNshMacRelease({
  adhoc = false,
  outputDir = dist,
  arch = process.arch,
  env = process.env
} = {}) {
  if (process.platform !== 'darwin') {
    throw new Error('finalizeNshMacRelease must run on macOS')
  }
  const nshArch = { arm64: 'aarch64', x64: 'x86_64' }[arch]
  if (!nshArch) {
    throw new Error(`Unsupported macOS architecture: ${arch}`)
  }
  const isMacRelease = !adhoc
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const desktopApp = await releaseInfo(join(root, 'v2/desktop'), false)
  const mobileApp = await releaseInfo(join(root, 'v2/mobile'), true)
  if (pkg.version !== desktopApp.version || mobileApp.version !== desktopApp.version) {
    throw new Error(
      `Version mismatch: package.json=${pkg.version}, desktop=${desktopApp.version}, mobile=${mobileApp.version}`
    )
  }
  const releaseTag = env.RELEASE_TAG?.trim()
  if (releaseTag && releaseTag !== `v${desktopApp.version}`) {
    throw new Error(`Release tag ${releaseTag} does not match expected v${desktopApp.version}`)
  }

  let expectedTeamId = ''
  let keychainFile = null
  let identity = '-'
  if (isMacRelease) {
    const envCheck = validateMacosReleaseEnv(env)
    if (!envCheck.ok) {
      throw new Error(`Invalid macOS release env:\n- ${envCheck.errors.join('\n- ')}`)
    }
    expectedTeamId = resolveMacTeamId(env)
    keychainFile = resolveMacKeychainPath(null, env, { isMacRelease: true })
    identity = resolveMacSigningIdentity({
      explicitIdentity: env.CSC_NAME ?? '',
      keychainFile,
      isMacRelease: true,
      expectedTeamId
    })
  }

  const tarName = `${desktopApp.name}-${desktopApp.version}-macos-${nshArch}.tar.gz`
  const tarPath = join(outputDir, tarName)
  if (!existsSync(tarPath)) {
    throw new Error(`Missing packaged NSH macOS archive: ${tarPath}`)
  }
  const dmgName = brand.macDmgArtifactName.replaceAll('${arch}', arch).replaceAll('${ext}', 'dmg')
  const zipName = brand.macZipArtifactName.replaceAll('${arch}', arch).replaceAll('${ext}', 'zip')
  const dmgPath = join(outputDir, dmgName)
  const zipPath = join(outputDir, zipName)
  const entitlementsPath = join(root, 'resources/build/entitlements.mac.plist')

  mkdirSync(outputDir, { recursive: true })
  const workDir = mkdtempSync(join(outputDir, '.mac-release-'))
  try {
    execFileSync('tar', ['-xzf', tarPath, '-C', workDir], { stdio: 'inherit' })
    const appBundleName = `${desktopApp.name}.app`
    const appPath = join(workDir, appBundleName)
    if (!existsSync(appPath)) {
      throw new Error(`Extracted archive did not contain ${appBundleName}`)
    }

    const nestedMachOs = collectNestedMachOFiles(appPath, desktopApp.name)
    for (const binaryPath of nestedMachOs) {
      const useJit = needsJitEntitlements(binaryPath, appPath)
      runCodesign({
        identity,
        targetPath: binaryPath,
        isMacRelease,
        keychainFile,
        entitlements: useJit ? entitlementsPath : null,
        deep: false
      })
      if (useJit) {
        assertNoGetTaskAllow(binaryPath)
      }
    }
    const orcadDir = join(appPath, 'Contents/Resources/out/orcad')
    const serverTarget = `darwin-${arch}`
    const agentBrowserFilename = orcadAgentBrowserNativeName('darwin', arch, 'glibc')
    const resealedVersion = computeOrcadFullVersion(orcadDir, {
      target: serverTarget,
      agentBrowserFilename
    })
    writeFileSync(join(orcadDir, ORCAD_VERSION_FILENAME), resealedVersion)
    console.log(`[release-macos] Updated packaged orcad .version to ${resealedVersion}`)

    runCodesign({
      identity,
      targetPath: appPath,
      isMacRelease,
      keychainFile,
      entitlements: entitlementsPath,
      deep: false
    })

    if (isMacRelease) {
      for (const binaryPath of nestedMachOs) {
        assertDeveloperIdSignature(binaryPath, expectedTeamId, { deep: false })
      }
      assertDeveloperIdSignature(appPath, expectedTeamId, { deep: true })
      const notaryZip = join(workDir, 'Sunshine-notary.zip')
      execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', appPath, notaryZip], {
        stdio: 'inherit'
      })
      submitNotaryAndStaple(notaryZip, appPath, env)
      assertGatekeeper(appPath, 'app')
    } else {
      execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' })
    }

    if (process.arch === arch) {
      await verifyPackagedDaemonHealth(appPath)
    }

    rmSync(zipPath, { force: true })
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', appPath, zipPath], {
      stdio: 'inherit'
    })
    execFileSync('tar', ['-czf', tarPath, appBundleName], {
      cwd: workDir,
      stdio: 'inherit',
      env: { ...env, COPYFILE_DISABLE: '1' }
    })

    const dmgStage = join(workDir, 'dmg-stage')
    mkdirSync(dmgStage, { recursive: true })
    execFileSync('/usr/bin/ditto', [appPath, join(dmgStage, appBundleName)], { stdio: 'inherit' })
    symlinkSync('/Applications', join(dmgStage, 'Applications'))
    rmSync(dmgPath, { force: true })
    execFileSync(
      '/usr/bin/hdiutil',
      [
        'create',
        '-volname',
        desktopApp.name,
        '-srcfolder',
        dmgStage,
        '-ov',
        '-format',
        'UDZO',
        '-imagekey',
        'zlib-level=9',
        dmgPath
      ],
      { stdio: 'inherit' }
    )

    const dmgSignArgs = ['--force', '--sign', identity]
    if (keychainFile) {
      dmgSignArgs.push('--keychain', keychainFile)
    }
    if (isMacRelease) {
      dmgSignArgs.push('--timestamp')
    }
    dmgSignArgs.push(dmgPath)
    execFileSync('codesign', dmgSignArgs, { stdio: 'inherit' })
    execFileSync('/usr/bin/hdiutil', ['verify', dmgPath], { stdio: 'inherit' })

    if (isMacRelease) {
      assertDeveloperIdSignature(dmgPath, expectedTeamId, { deep: false })
      submitNotaryAndStaple(dmgPath, dmgPath, env)
      assertDeveloperIdSignature(dmgPath, expectedTeamId, { deep: false })
      assertGatekeeper(dmgPath, 'dmg')
    } else {
      execFileSync('codesign', ['--verify', '--strict', dmgPath], { stdio: 'inherit' })
    }

    const dmgMb = (statSync(dmgPath).size / (1024 * 1024)).toFixed(2)
    const zipMb = (statSync(zipPath).size / (1024 * 1024)).toFixed(2)
    console.log(
      `[release-macos] OK (${isMacRelease ? 'release' : 'adhoc'}) — ${dmgName} (${dmgMb} MB), ${zipName} (${zipMb} MB)`
    )
    return { dmgPath, zipPath, tarPath }
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const adhoc = process.argv.includes('--adhoc') || process.env.ORCA_MAC_RELEASE !== '1'
  if (!process.argv.includes('--adhoc') && process.env.ORCA_MAC_RELEASE !== '1') {
    console.error('Pass --adhoc for local DMG packaging or set ORCA_MAC_RELEASE=1 for release.')
    process.exit(1)
  }
  await finalizeNshMacRelease({ adhoc })
}
