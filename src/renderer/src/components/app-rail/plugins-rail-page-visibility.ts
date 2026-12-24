import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'

type PluginsEntrySettings = Partial<Pick<GlobalSettings, 'showPluginsButton'>> | null

export function shouldShowPluginsRailPage(
  settings: PluginsEntrySettings | undefined,
  webClient = isWebClientLocation()
): boolean {
  return PERSONAL_PHASE1_SURFACES.plugins && settings?.showPluginsButton === true && !webClient
}
