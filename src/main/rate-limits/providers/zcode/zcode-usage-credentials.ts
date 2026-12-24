import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

export const ZCODE_PLAN_CREDENTIAL_SOURCE = 'orca-plan'
export type ZcodePlanCredential = { apiKey: string; baseUrl: string }
export type ZcodeUsageCredentials = { apiKey: string; quotaUrl: string; authProvenance: string }
export type ZcodeUsageCredentialOptions = {
  configPath?: string
}
export type ZcodeUsageCredentialRead =
  | { status: 'unavailable' }
  | { status: 'error'; reason?: 'os-keychain' }
  | { status: 'ok'; credentials: ZcodeUsageCredentials; source: string }

export function resolveUsageCredentials(
  _key: string,
  _baseUrl: string,
  _identity: string
): ZcodeUsageCredentials | null {
  return null
}

export function readZcodeUsageCredentials(
  _options: ZcodeUsageCredentialOptions = {}
): ZcodeUsageCredentialRead {
  return { status: 'unavailable' }
}

export function hasZcodeCliPlanCredentials(_configPath?: string): boolean {
  return false
}

export function isZcodeUsageCredentialCurrent(_usage: ProviderRateLimits): boolean {
  return true
}
