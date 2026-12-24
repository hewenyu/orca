import type { AppState } from '../../store/types'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

type AppRootSurfaceSettingsState = Pick<AppState, 'settings'>

export function selectAppRootSurfaceVoiceEnabled(state: AppRootSurfaceSettingsState): boolean {
  return PERSONAL_PHASE1_SURFACES.voiceDictation && state.settings?.voice?.enabled === true
}

export function selectAppRootSurfacePetEnabled(state: AppRootSurfaceSettingsState): boolean {
  return state.settings?.experimentalPet === true
}

export function selectAppRootSurfaceTelemetryOptedIn(
  state: AppRootSurfaceSettingsState
): boolean | 'unknown' {
  return state.settings?.telemetry?.optedIn ?? 'unknown'
}
