const { execFileSync, spawnSync } = require('node:child_process')

const APPLE_CERT_PREFIXES = [
  'Developer ID Application:',
  'Developer ID Installer:',
  '3rd Party Mac Developer Application:',
  '3rd Party Mac Developer Installer:',
  'Apple Development:',
  'Apple Distribution:',
  'Mac Developer:'
]

function trimEnv(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function stripAppleCertificatePrefix(identity) {
  const trimmed = trimEnv(identity)
  for (const prefix of APPLE_CERT_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length).trim()
    }
  }
  return trimmed
}

function resolveMacTeamId(env = process.env) {
  return trimEnv(env.ORCA_MAC_TEAM_ID) || trimEnv(env.APPLE_TEAM_ID) || ''
}

function resolveMacKeychainPath(packagerKeychainFile, env = process.env, { isMacRelease = true } = {}) {
  if (!isMacRelease) {
    return trimEnv(env.ORCA_LOCAL_SIGN_KEYCHAIN) || null
  }
  return trimEnv(packagerKeychainFile) || trimEnv(env.CSC_KEYCHAIN) || null
}

function extractSigningIdentityEntries(securityOutput) {
  if (typeof securityOutput !== 'string' || securityOutput.length === 0) {
    return []
  }
  const entries = []
  for (const line of securityOutput.split(/\r?\n/)) {
    const match = line.match(/\b([0-9A-Fa-f]{40})\s+"([^"]+)"/)
    if (match?.[1] && match?.[2]) {
      entries.push({ hash: match[1].toUpperCase(), name: match[2] })
      continue
    }
    const nameOnly = line.match(/"([^"]+)"/)
    if (nameOnly?.[1]) {
      entries.push({ hash: null, name: nameOnly[1] })
    }
  }
  return entries
}

function extractSigningIdentities(securityOutput) {
  return extractSigningIdentityEntries(securityOutput).map((entry) => entry.name)
}

function matchesTeamId(identity, expectedTeamId) {
  return !expectedTeamId || identity.includes(`(${expectedTeamId})`)
}

function isReleaseDeveloperIdName(identity, expectedTeamId) {
  return (
    typeof identity === 'string' &&
    identity.includes('Developer ID Application:') &&
    matchesTeamId(identity, expectedTeamId)
  )
}

function readInstalledSecurityOutput(keychainFile = null) {
  try {
    const args = ['find-identity', '-v', '-p', 'codesigning']
    if (keychainFile) {
      args.push(keychainFile)
    }
    const result = spawnSync('security', args, { encoding: 'utf8' })
    if (result.status !== 0 || !result.stdout) {
      return ''
    }
    return result.stdout
  } catch {
    return ''
  }
}

function validateExplicitReleaseIdentity(
  explicit,
  {
    keychainFile = null,
    expectedTeamId = '',
    allowDeferredCscLink = false,
    hasCscLink = false,
    securityOutput = null
  } = {}
) {
  if (explicit === '-') {
    throw new Error('Refusing ad-hoc signing identity "-" during macOS release build.')
  }
  const canDeferMissingCert = Boolean(allowDeferredCscLink && hasCscLink && !keychainFile)
  if (/^[0-9a-f]{40}$/i.test(explicit)) {
    const output = securityOutput ?? readInstalledSecurityOutput(keychainFile)
    const entry = extractSigningIdentityEntries(output).find(
      (candidate) => candidate.hash === explicit.toUpperCase()
    )
    if (!entry) {
      if (canDeferMissingCert) {
        return '-'
      }
      throw new Error(
        `Signing identity hash ${explicit} was not found in ${keychainFile ? `keychain ${keychainFile}` : 'codesigning keychains'}.`
      )
    }
    if (!isReleaseDeveloperIdName(entry.name, expectedTeamId)) {
      throw new Error(
        `Signing identity hash ${explicit} (${entry.name}) is not a matching Developer ID Application identity${expectedTeamId ? ` for team ${expectedTeamId}` : ''}.`
      )
    }
    return explicit
  }
  const matchedPrefix = APPLE_CERT_PREFIXES.find((prefix) => explicit.startsWith(prefix))
  if (matchedPrefix) {
    if (matchedPrefix !== 'Developer ID Application:') {
      throw new Error(
        `Refusing non-Developer-ID signing identity "${explicit}" during macOS release build.`
      )
    }
    if (!matchesTeamId(explicit, expectedTeamId)) {
      throw new Error(
        `Signing identity "${explicit}" does not match expected team ${expectedTeamId}.`
      )
    }
    return explicit
  }
  const explicitTeam = explicit.match(/\(([A-Z0-9]{10})\)/)?.[1]
  if (expectedTeamId && explicitTeam && explicitTeam !== expectedTeamId) {
    throw new Error(
      `Signing identity "${explicit}" does not match expected team ${expectedTeamId}.`
    )
  }
  const output = securityOutput ?? readInstalledSecurityOutput(keychainFile)
  const matchingEntry = extractSigningIdentityEntries(output).find(
    (candidate) =>
      isReleaseDeveloperIdName(candidate.name, expectedTeamId) && candidate.name.includes(explicit)
  )
  if (!matchingEntry) {
    if (canDeferMissingCert) {
      return '-'
    }
    throw new Error(
      `No Developer ID Application signing identity matching "${explicit}"${expectedTeamId ? ` for team ${expectedTeamId}` : ''} was found in ${keychainFile ? `keychain ${keychainFile}` : 'codesigning keychains'}.`
    )
  }
  return matchingEntry.name
}

function selectMacSigningIdentityFromOutput(
  securityOutput,
  { isMacRelease = false, expectedTeamId = '' } = {}
) {
  const identities = extractSigningIdentities(securityOutput)
  const developerIdMatches = identities.filter((id) => id.includes('Developer ID Application:'))
  const firstDistribution = identities.find((id) => id.includes('Apple Distribution:'))
  const developmentMatches = identities.filter((id) => id.includes('Apple Development:'))

  if (isMacRelease) {
    return developerIdMatches.find((id) => matchesTeamId(id, expectedTeamId)) ?? null
  }

  const localDev = developmentMatches.find((id) => matchesTeamId(id, expectedTeamId))
  if (localDev) {
    return localDev
  }
  const localDeveloperId = developerIdMatches.find((id) => matchesTeamId(id, expectedTeamId))
  if (localDeveloperId) {
    return localDeveloperId
  }
  return developmentMatches[0] ?? developerIdMatches[0] ?? firstDistribution ?? null
}

function findInstalledMacSigningIdentity({
  keychainFile = null,
  isMacRelease = false,
  expectedTeamId = '',
  securityOutput = null
} = {}) {
  const output = securityOutput ?? readInstalledSecurityOutput(keychainFile)
  if (!output) {
    return null
  }
  return selectMacSigningIdentityFromOutput(output, { isMacRelease, expectedTeamId })
}

function resolveMacSigningIdentity({
  explicitIdentity = '',
  keychainFile = null,
  isMacRelease = false,
  expectedTeamId = '',
  allowDeferredCscLink = false,
  hasCscLink = false,
  securityOutput = null
} = {}) {
  const explicit = trimEnv(explicitIdentity)
  if (explicit) {
    if (isMacRelease) {
      return validateExplicitReleaseIdentity(explicit, {
        keychainFile,
        expectedTeamId,
        allowDeferredCscLink,
        hasCscLink,
        securityOutput
      })
    }
    if (
      explicit !== '-' &&
      !/^[0-9a-f]{40}$/i.test(explicit) &&
      !APPLE_CERT_PREFIXES.some((prefix) => explicit.startsWith(prefix))
    ) {
      const output = securityOutput ?? readInstalledSecurityOutput(keychainFile)
      const matching = extractSigningIdentityEntries(output).filter((candidate) =>
        candidate.name.includes(explicit)
      )
      const preferred =
        matching.find((candidate) => candidate.name.startsWith('Apple Development:')) ??
        matching.find((candidate) => candidate.name.startsWith('Developer ID Application:')) ??
        matching[0]
      if (preferred) {
        return preferred.name
      }
    }
    return explicit
  }
  const installed = findInstalledMacSigningIdentity({
    keychainFile,
    isMacRelease,
    expectedTeamId,
    securityOutput
  })
  if (installed) {
    return installed
  }
  if (isMacRelease) {
    if (allowDeferredCscLink && hasCscLink && !keychainFile) {
      return '-'
    }
    const scope = keychainFile ? `keychain ${keychainFile}` : 'default keychain search list'
    const teamHint = expectedTeamId ? ` for team ${expectedTeamId}` : ''
    throw new Error(`Missing Developer ID Application signing identity${teamHint} in ${scope}.`)
  }
  return '-'
}

function buildMacCodesignArgs({
  identity,
  targetPath,
  isMacRelease = false,
  keychainFile = null,
  entitlements = null,
  deep = false
}) {
  if (isMacRelease && (!identity || identity === '-')) {
    throw new Error('Refusing ad-hoc or empty signing identity during macOS release build.')
  }
  const args = ['--force']
  if (deep) {
    args.push('--deep')
  }
  args.push('--sign', identity)
  if (keychainFile) {
    args.push('--keychain', keychainFile)
  }
  if (isMacRelease) {
    args.push('--options', 'runtime', '--timestamp')
  }
  if (entitlements) {
    args.push('--entitlements', entitlements)
  }
  args.push(targetPath)
  return args
}

function readCodesignTeamIdentifier(targetPath) {
  const result = spawnSync('codesign', ['-dvv', targetPath], { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(
      `codesign -dvv failed for ${targetPath}: ${(result.stderr || result.stdout || '').trim()}`
    )
  }
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
  const teamMatch = output.match(/^TeamIdentifier=(.+)$/m)
  const authorityMatch = output.match(/^Authority=(.+)$/m)
  return {
    teamId: teamMatch?.[1]?.trim() ?? '',
    authority: authorityMatch?.[1]?.trim() ?? '',
    signature: output.match(/^Signature=(.+)$/m)?.[1]?.trim() ?? ''
  }
}

function runCodesign(options) {
  const args = buildMacCodesignArgs(options)
  execFileSync('codesign', args, { stdio: 'inherit' })
}

module.exports = {
  APPLE_CERT_PREFIXES,
  buildMacCodesignArgs,
  extractSigningIdentities,
  findInstalledMacSigningIdentity,
  readCodesignTeamIdentifier,
  resolveMacKeychainPath,
  resolveMacSigningIdentity,
  resolveMacTeamId,
  runCodesign,
  selectMacSigningIdentityFromOutput,
  stripAppleCertificatePrefix
}
