import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { stripAppleCertificatePrefix } = require('./macos-signing-identity.cjs')

export function createLocalBuildVersion(baseVersion, timestamp, commit) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(baseVersion)) {
    throw new Error(`Package version is not valid semver: ${baseVersion}`)
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw new Error('Local build timestamp is invalid.')
  }
  const sanitizedCommit = commit.replace(/[^0-9A-Za-z-]/g, '').slice(0, 12)
  if (!sanitizedCommit) {
    throw new Error('Git commit identity is empty.')
  }
  const suffix = `local.${timestamp}.${sanitizedCommit}`
  return baseVersion.includes('-') ? `${baseVersion}.${suffix}` : `${baseVersion}-${suffix}`
}

export function getLocalBuildIdentity(env = process.env) {
  const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
  const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    encoding: 'utf8',
    env: buildMacLocalEnv(env)
  }).trim()
  return {
    commit,
    version: createLocalBuildVersion(packageJson.version, Date.now(), commit)
  }
}

export function buildMacLocalElectronBuilderArgs({
  env = process.env,
  hostArch = process.arch,
  extraArgs = []
} = {}) {
  const args = [
    'exec',
    'electron-builder',
    '--config',
    'config/electron-builder.config.cjs',
    '--mac'
  ]
  const filteredArgs = extraArgs.filter((arg) => arg !== '--with-prep')
  const hasExplicitArch = filteredArgs.some(
    (arg) => arg === '--x64' || arg === '--arm64' || arg === '--universal'
  )
  const configuredBunAot = env.ORCA_BUNDLED_BUN_AOT_RUNTIME?.trim()
  // Restrict to host arch unless the configured path explicitly provides both macOS slices.
  // Explicit target names (`dmg zip`) prevent electron-builder from expanding `mac.target` back to both arches.
  if (!hasExplicitArch && configuredBunAot && !configuredBunAot.includes('${arch}')) {
    const resolved = resolve(configuredBunAot)
    const hasBothMacSlices =
      existsSync(resolved) &&
      lstatSync(resolved).isDirectory() &&
      existsSync(join(resolved, 'orca-runtime-darwin-x64')) &&
      existsSync(join(resolved, 'orca-runtime-darwin-arm64'))
    if (!hasBothMacSlices && (hostArch === 'x64' || hostArch === 'arm64')) {
      args.push('dmg', 'zip', `--${hostArch}`)
    }
  }
  args.push(...filteredArgs)
  return args
}

export const MAC_LOCAL_PREP_STEPS = [
  ['run', 'build:desktop'],
  ['run', 'build:native'],
  ['run', 'ensure:electron-runtime']
]

const CLOUD_RELEASE_SIGNING_ENV_KEYS = [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'CSC_KEYCHAIN',
  'CSC_NAME',
  'APPLE_KEYCHAIN',
  'APPLE_KEYCHAIN_PROFILE',
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_API_KEY',
  'APPLE_API_KEY_ID',
  'APPLE_API_ISSUER',
  'KILN_KEYCHAIN',
  'ORCA_MAC_RELEASE',
  'ORCA_MAC_HOURLY',
  'ORCA_MAC_ADHOC',
  'ORCA_MAC_TEAM_ID',
  'APPLE_TEAM_ID'
]

export function buildMacLocalEnv(env = process.env, { commit, version } = {}) {
  const isolated = { ...env }
  for (const key of CLOUD_RELEASE_SIGNING_ENV_KEYS) {
    delete isolated[key]
  }
  const localSignIdentity = env.ORCA_LOCAL_SIGN_IDENTITY?.trim()
  if (localSignIdentity === '-') {
    isolated.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
  } else if (localSignIdentity) {
    isolated.CSC_NAME = stripAppleCertificatePrefix(localSignIdentity)
  }
  const localSignKeychain = env.ORCA_LOCAL_SIGN_KEYCHAIN?.trim()
  if (localSignKeychain) {
    isolated.CSC_KEYCHAIN = localSignKeychain
  }
  if (commit) {
    isolated.ORCA_BUILD_COMMIT = env.ORCA_BUILD_COMMIT?.trim() || commit
  }
  if (version) {
    isolated.ORCA_LOCAL_BUILD_VERSION = version
  }
  return isolated
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const cliArgs = process.argv.slice(2)
  const runPrepSteps = cliArgs.includes('--with-prep')
  const baseSanitizedEnv = buildMacLocalEnv(process.env)
  const identity = getLocalBuildIdentity(baseSanitizedEnv)
  const version = baseSanitizedEnv.ORCA_LOCAL_BUILD_VERSION?.trim() || identity.version
  const sanitizedEnv = buildMacLocalEnv(baseSanitizedEnv, { commit: identity.commit, version })
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  console.log(`[build:mac] local update version ${version}`)
  if (runPrepSteps) {
    for (const prepArgs of MAC_LOCAL_PREP_STEPS) {
      execFileSync(pnpmCmd, prepArgs, { env: sanitizedEnv, stdio: 'inherit' })
    }
  }
  execFileSync(pnpmCmd, buildMacLocalElectronBuilderArgs({ env: sanitizedEnv, extraArgs: cliArgs }), {
    env: sanitizedEnv,
    stdio: 'inherit'
  })
}
