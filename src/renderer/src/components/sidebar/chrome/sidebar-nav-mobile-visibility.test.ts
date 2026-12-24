import { describe, expect, it } from 'vitest'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import { shouldShowMobileButton } from './SidebarNav'

describe('sidebar Mobile item visibility', () => {
  it('stays hidden before settings load and when no choice is saved', () => {
    expect(shouldShowMobileButton(null)).toBe(false)
    expect(shouldShowMobileButton(undefined)).toBe(false)
    expect(shouldShowMobileButton({})).toBe(false)
  })

  it('follows a saved choice when mobile remote control is enabled and stays hidden when stripped', () => {
    expect(shouldShowMobileButton({ showMobileButton: true })).toBe(
      PERSONAL_PHASE1_SURFACES.mobileRemoteControl
    )
    expect(shouldShowMobileButton({ showMobileButton: false })).toBe(false)
  })
})
