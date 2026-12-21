import { describe, expect, it } from 'vitest'
import {
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  embeddedBrowserDisabledMessage,
  isSettingsSectionStrippedInPhase1,
  remoteDispatchDisabledMessage,
  remotePairingDisabledMessage
} from './phase1-surface-policy'

describe('Phase 1 stripped surface policy', () => {
  it('marks all four Phase 1 stripped surfaces as disabled', () => {
    expect(PERSONAL_PHASE1_SURFACES).toEqual({
      remotePairingAndDispatch: false,
      workerToWorkerChat: false,
      nestedLayer3Orchestration: false,
      embeddedBrowser: false
    })
    expect(PHASE1_STRIPPED_SURFACE_CODE).toBe('phase1_surface_disabled')
  })

  it('strips remote, mobile, and browser settings sections while keeping core local IDE sections', () => {
    for (const stripped of ['servers', 'ssh', 'mobile', 'mobile-emulator', 'browser']) {
      expect(isSettingsSectionStrippedInPhase1(stripped)).toBe(true)
    }
    for (const kept of ['general', 'agents', 'orchestration', 'skills-mcp', 'computer-use']) {
      expect(isSettingsSectionStrippedInPhase1(kept)).toBe(false)
    }
  })

  it('produces actionable refusal messages for remote dispatch, remote pairing, and embedded browser', () => {
    expect(remoteDispatchDisabledMessage('build-box')).toContain('--on build-box')
    expect(remotePairingDisabledMessage()).toContain('Orca Personal Phase 1')
    expect(embeddedBrowserDisabledMessage()).toContain('Embedded Browser')
  })
})
