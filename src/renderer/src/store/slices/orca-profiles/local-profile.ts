import type { StateCreator } from 'zustand'
import {
  DEFAULT_LOCAL_ORCA_PROFILE_ID,
  type OrcaProfileAuthStatus,
  type OrcaProfileSummary
} from '../../../../../shared/orca-profiles/orca-profiles'
import type { AppState } from '../../types'

// Local thread history and session caches share the default disk profile.
export type LocalProfileSlice = {
  activeOrcaProfileId: string
  orcaProfiles: OrcaProfileSummary[]
  orcaProfileAuthStatus: OrcaProfileAuthStatus | null
}

export const createLocalProfileSlice: StateCreator<AppState, [], [], LocalProfileSlice> = () => ({
  activeOrcaProfileId: DEFAULT_LOCAL_ORCA_PROFILE_ID,
  orcaProfiles: [],
  orcaProfileAuthStatus: null
})
