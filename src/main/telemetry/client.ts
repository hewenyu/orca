import type * as events from '../../shared/telemetry/telemetry-event-classification'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'

// Preserve the typed event boundary for local feature callers. Nothing is queued or transmitted.
const TELEMETRY_ENABLED = false

export const isTelemetryEnabled = (): boolean => TELEMETRY_ENABLED
export const isTelemetryInitialized = (): boolean => false
export const telemetrySettings = (): GlobalSettings['telemetry'] | undefined => undefined
export function onTelemetryAvailable(_listener: () => void): () => void {
  return () => {}
}

export function track<N extends events.EventName>(_name: N, _props: events.EventProps<N>): boolean {
  return false
}

export function shutdownTelemetry(): Promise<void> {
  return Promise.resolve()
}
