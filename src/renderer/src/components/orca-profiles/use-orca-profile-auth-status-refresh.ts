import { useEffect } from 'react'
import { appStoreActions } from '@/store/actions'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

/** Re-read auth on surface mount unless a read just landed; retain the cached display while fetching. */
export function useOrcaProfileAuthStatusRefresh(enabled = true): void {
  const fetchAuthStatus = appStoreActions.fetchOrcaProfileAuthStatus
  useEffect(() => {
    if (!enabled || !PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
      return
    }
    void fetchAuthStatus('mount')
  }, [enabled, fetchAuthStatus])
}
