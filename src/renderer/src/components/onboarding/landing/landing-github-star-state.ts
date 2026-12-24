import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

export type LandingStarState = 'loading' | 'starred' | 'not-starred' | 'web-fallback' | 'hidden'

/** Own star lookup at Landing lifetime so repo-catalog flicker cannot remount the footer button and repeat gh calls. */
export function useLandingOrcaStarState(): [
  LandingStarState,
  Dispatch<SetStateAction<LandingStarState>>
] {
  const [state, setState] = useState<LandingStarState>(
    PERSONAL_PHASE1_SURFACES.orcaCloudAccount ? 'loading' : 'hidden'
  )

  useEffect(() => {
    if (!PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
      return
    }
    let cancelled = false
    void window.api.gh.checkOrcaStarred().then((result) => {
      if (cancelled) {
        return
      }
      if (result === null) {
        setState('web-fallback')
      } else {
        setState(result ? 'starred' : 'not-starred')
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  return [state, setState]
}
