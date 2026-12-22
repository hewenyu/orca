import type {
  EventName,
  EventProps
} from '../../../../shared/telemetry/telemetry-event-classification'
import type { TelemetryConsentState } from '../../../../shared/telemetry/telemetry-consent-types'
import '../../../../shared/agent-status/identity/agent-kind'

export function recordAdmittedTerminalUserInput(): void {}

export function track<N extends EventName>(_name: N, _props: EventProps<N>): void {}

export function trackWithResult<N extends EventName>(
  _name: N,
  _props: EventProps<N>
): Promise<boolean | void> {
  return Promise.resolve(false)
}

export function getConsentState(): Promise<TelemetryConsentState> {
  return Promise.resolve({ effective: 'disabled', reason: 'orca_disabled' })
}
