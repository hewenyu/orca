import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { TelemetryConsentState } from '../../shared/telemetry/telemetry-consent-types'
export type ConsentState = TelemetryConsentState

const isEnvVarTruthy = (key: string): boolean => /^(1|true)$/i.test(process.env[key]?.trim() ?? '')

export function resolveTelemetryDisableEnv(): ConsentState | null {
  if (isEnvVarTruthy('DO_NOT_TRACK')) {
    return { effective: 'disabled', reason: 'do_not_track' }
  }
  if (isEnvVarTruthy('ORCA_TELEMETRY_DISABLED')) {
    return { effective: 'disabled', reason: 'orca_disabled' }
  }
  return null
}

// Imported settings must never reactivate collection in this local build.
export function resolveConsent(_settings: Pick<GlobalSettings, 'telemetry'>): ConsentState {
  return { effective: 'disabled', reason: 'orca_disabled' }
}
