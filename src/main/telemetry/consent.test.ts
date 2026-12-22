import { expect, it } from 'vitest'
import { resolveConsent } from './consent'

it('disables telemetry even if a profile previously opted in', () => {
  expect(
    resolveConsent({
      telemetry: { optedIn: true, installId: 'local', existedBeforeTelemetryRelease: true }
    }).effective
  ).toBe('disabled')
})
