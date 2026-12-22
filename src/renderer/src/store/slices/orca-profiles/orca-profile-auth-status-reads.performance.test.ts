// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import { useAppStore } from '@/store/index'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('skips cloud auth status IPC reads when Orca Cloud account is disabled in Phase 1', async () => {
  expect(PERSONAL_PHASE1_SURFACES.orcaCloudAccount).toBe(false)
  vi.useFakeTimers()
  const authStatus = vi.fn().mockResolvedValue({ state: 'local', configured: true })
  vi.stubGlobal('api', { orcaProfiles: { authStatus } })
  const { fetchOrcaProfileAuthStatus } = useAppStore.getState()

  expect(await fetchOrcaProfileAuthStatus('mount')).toBeNull()
  expect(await fetchOrcaProfileAuthStatus()).toBeNull()
  vi.advanceTimersByTime(60_000)
  expect(await fetchOrcaProfileAuthStatus('mount')).toBeNull()
  expect(authStatus).not.toHaveBeenCalled()
})
