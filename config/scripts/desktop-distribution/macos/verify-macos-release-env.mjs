#!/usr/bin/env node
import { resolve } from 'node:path'

function hasValue(env, key) {
  return typeof env[key] === 'string' && env[key].trim().length > 0
}

export function validateMacosReleaseEnv(env = process.env) {
  const errors = []

  const hasCscLink = hasValue(env, 'CSC_LINK')
  const hasCscKeyPassword = hasValue(env, 'CSC_KEY_PASSWORD')
  const hasCscKeychain = hasValue(env, 'CSC_KEYCHAIN')
  const hasCscName = hasValue(env, 'CSC_NAME')

  let signingMode = null
  if (hasCscKeychain || hasCscName) {
    signingMode = hasCscKeychain ? 'keychain' : 'identity'
  }
  if (hasCscLink) {
    if (!hasCscKeyPassword) {
      errors.push('CSC_KEY_PASSWORD (required when CSC_LINK is set)')
    } else {
      signingMode = 'csc-link'
    }
  } else if (!signingMode) {
    errors.push(
      'Signing credentials: set CSC_KEYCHAIN (Kiln temporary keychain) or CSC_LINK + CSC_KEY_PASSWORD'
    )
  }

  const hasAppleId = hasValue(env, 'APPLE_ID')
  const hasApplePassword = hasValue(env, 'APPLE_APP_SPECIFIC_PASSWORD')
  const hasAppleTeamId = hasValue(env, 'APPLE_TEAM_ID')
  const hasKeychainProfile = hasValue(env, 'APPLE_KEYCHAIN_PROFILE')
  const hasApiKey = hasValue(env, 'APPLE_API_KEY')
  const hasApiKeyId = hasValue(env, 'APPLE_API_KEY_ID')
  const hasApiIssuer = hasValue(env, 'APPLE_API_ISSUER')

  let notarizationMode = null
  if (hasAppleId || hasApplePassword) {
    if (!hasAppleId) {
      errors.push('APPLE_ID (required when APPLE_APP_SPECIFIC_PASSWORD is set)')
    }
    if (!hasApplePassword) {
      errors.push(
        hasKeychainProfile
          ? 'APPLE_ID is set without APPLE_APP_SPECIFIC_PASSWORD; unset APPLE_ID so electron-builder uses APPLE_KEYCHAIN_PROFILE'
          : 'APPLE_APP_SPECIFIC_PASSWORD (required when APPLE_ID is set)'
      )
    }
    if (!hasAppleTeamId) {
      errors.push('APPLE_TEAM_ID (required for Apple ID notarization)')
    }
    if (hasAppleId && hasApplePassword && hasAppleTeamId) {
      notarizationMode = 'apple-id'
    }
  } else if (hasApiKey || hasApiKeyId || hasApiIssuer) {
    if (!hasApiKey) {
      errors.push('APPLE_API_KEY')
    }
    if (!hasApiKeyId) {
      errors.push('APPLE_API_KEY_ID')
    }
    if (!hasApiIssuer) {
      errors.push('APPLE_API_ISSUER')
    }
    if (hasApiKey && hasApiKeyId && hasApiIssuer) {
      notarizationMode = 'api-key'
    }
  } else if (hasKeychainProfile) {
    if (!hasAppleTeamId) {
      errors.push('APPLE_TEAM_ID (required to verify TeamIdentifier on signed macOS release)')
    } else {
      notarizationMode = 'keychain-profile'
    }
  } else {
    errors.push(
      'Notarization credentials: set APPLE_KEYCHAIN_PROFILE (+ APPLE_KEYCHAIN, APPLE_TEAM_ID), APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID, or APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER'
    )
  }

  return {
    ok: errors.length === 0,
    signingMode,
    notarizationMode,
    errors
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const result = validateMacosReleaseEnv(process.env)
  if (!result.ok) {
    // Allow local ad-hoc validation via pnpm build:mac, but fail release builds before unsigned artifacts ship.
    console.error('Invalid or missing macOS release signing/notarization environment variables:')
    for (const issue of result.errors) {
      console.error(`- ${issue}`)
    }
    console.error('')
    console.error('Use `pnpm build:mac` for local builds, or configure Kiln signing')
    console.error('(CSC_KEYCHAIN + APPLE_KEYCHAIN + APPLE_KEYCHAIN_PROFILE + APPLE_TEAM_ID)')
    console.error('or legacy CSC_LINK + APPLE_ID credentials before running a production release.')
    process.exit(1)
  }
  console.log(
    `[verify-macos-release-env] OK (signing=${result.signingMode}, notarization=${result.notarizationMode})`
  )
}
