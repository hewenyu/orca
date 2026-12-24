import { appStoreActions } from '@/store/actions'
import type { AppState } from '@/store/types'
import { useAppStore } from '@/store/index'
import {
  shouldShowArtifactsButton,
  shouldShowAutomationsButton,
  shouldShowMobileButton,
  shouldShowSkillsButton
} from '@/components/sidebar/chrome/SidebarNav'
import { navigateFromRail } from './app-rail-navigation'
import { shouldShowPluginsRailPage } from './plugins-rail-page-visibility'
import { APP_RAIL_DESTINATION_IDS, type AppRailDestinationId } from './app-rail-layout'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

export { APP_RAIL_DESTINATION_IDS, type AppRailDestinationId } from './app-rail-layout'

export const AVAILABLE_APP_RAIL_DESTINATION_IDS: readonly AppRailDestinationId[] =
  APP_RAIL_DESTINATION_IDS.filter(
    (id) =>
      (id !== 'tasks' || PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) &&
      (id !== 'automations' || PERSONAL_PHASE1_SURFACES.automations) &&
      (id !== 'plugins' || PERSONAL_PHASE1_SURFACES.plugins) &&
      (id !== 'mobile' || PERSONAL_PHASE1_SURFACES.mobileRemoteControl) &&
      (id !== 'artifacts' || PERSONAL_PHASE1_SURFACES.orcaCloudAccount)
  )

// The same visibility preferences the list rows read.
const DESTINATION_VISIBLE: Record<
  AppRailDestinationId,
  (settings: AppState['settings']) => boolean
> = {
  tasks: (settings) =>
    PERSONAL_PHASE1_SURFACES.externalTaskIntegrations && settings?.showTasksButton !== false,
  automations: shouldShowAutomationsButton,
  artifacts: shouldShowArtifactsButton,
  skills: shouldShowSkillsButton,
  plugins: shouldShowPluginsRailPage,
  mobile: shouldShowMobileButton
}

// The settings Settings' "Show … button" switches write, so Customize persists through the same path.
const DESTINATION_SETTING: Record<
  AppRailDestinationId,
  | 'showTasksButton'
  | 'showAutomationsButton'
  | 'showArtifactsButton'
  | 'showSkillsButton'
  | 'showPluginsButton'
  | 'showMobileButton'
> = {
  tasks: 'showTasksButton',
  automations: 'showAutomationsButton',
  artifacts: 'showArtifactsButton',
  skills: 'showSkillsButton',
  plugins: 'showPluginsButton',
  mobile: 'showMobileButton'
}

/** Show or hide a rail page. Like Settings' switch, hiding the current page leaves it open; only the button goes. */
export function setRailDestinationShown(id: AppRailDestinationId, shown: boolean): void {
  appStoreActions.updateAppRailPreferences({ [DESTINATION_SETTING[id]]: shown })
}

const DESTINATION_OPEN: Record<AppRailDestinationId, (state: AppState) => void> = {
  tasks: (state) => state.openTaskPage(),
  automations: (state) => state.openAutomationsPage(),
  artifacts: (state) => state.openArtifactsPage(),
  skills: (state) => state.openSkillsPage(),
  plugins: (state) => state.openPluginsPage(),
  mobile: (state) => state.openMobilePage()
}

function isRailDestinationId(value: string): value is AppRailDestinationId {
  return APP_RAIL_DESTINATION_IDS.some((id) => id === value)
}

export function isRailDestinationShown(
  s: Pick<AppState, 'settings'> & Partial<Pick<AppState, 'appRailPreview'>>,
  id: AppRailDestinationId
): boolean {
  if (id === 'tasks' && !PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) {
    return false
  }
  if (id === 'automations' && !PERSONAL_PHASE1_SURFACES.automations) {
    return false
  }
  if (id === 'plugins' && !PERSONAL_PHASE1_SURFACES.plugins) {
    return false
  }
  if (id === 'mobile' && !PERSONAL_PHASE1_SURFACES.mobileRemoteControl) {
    return false
  }
  if (id === 'artifacts' && !PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    return false
  }
  if (id === 'skills' && !s.settings?.skillsPageAvailable) {
    return false
  }
  return (
    s.appRailPreview?.preferences[DESTINATION_SETTING[id]] ?? DESTINATION_VISIBLE[id](s.settings)
  )
}

/** Shown destinations in rail order, joined into one string so the subscription compares a primitive. */
export function selectShownRailDestinationsKey(
  s: Pick<AppState, 'settings'> & Partial<Pick<AppState, 'appRailPreview'>>
): string {
  return APP_RAIL_DESTINATION_IDS.filter((id) => isRailDestinationShown(s, id)).join(',')
}

export function shownRailDestinationsFromKey(key: string): AppRailDestinationId[] {
  const shown = key.split(',')
  return APP_RAIL_DESTINATION_IDS.filter(
    (id) =>
      shown.includes(id) &&
      (id !== 'tasks' || PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) &&
      (id !== 'automations' || PERSONAL_PHASE1_SURFACES.automations) &&
      (id !== 'plugins' || PERSONAL_PHASE1_SURFACES.plugins) &&
      (id !== 'mobile' || PERSONAL_PHASE1_SURFACES.mobileRemoteControl) &&
      (id !== 'artifacts' || PERSONAL_PHASE1_SURFACES.orcaCloudAccount)
  )
}

export const selectCurrentRailDestination = (s: AppState): AppRailDestinationId | null => {
  if (!isRailDestinationId(s.activeView)) {
    return null
  }
  if (s.activeView === 'tasks' && !PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) {
    return null
  }
  if (s.activeView === 'automations' && !PERSONAL_PHASE1_SURFACES.automations) {
    return null
  }
  if (s.activeView === 'plugins' && !PERSONAL_PHASE1_SURFACES.plugins) {
    return null
  }
  if (s.activeView === 'mobile' && !PERSONAL_PHASE1_SURFACES.mobileRemoteControl) {
    return null
  }
  if (s.activeView === 'artifacts' && !PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    return null
  }
  return s.activeView
}

/**
 * Open a rail destination. From Settings this runs only after its discard check approves, and Settings closes first so
 * the destination's own Close returns to the view before Settings rather than into Settings. An already-current
 * destination is left as it is: re-opening would reset its page state.
 */
export function activateRailDestination(id: AppRailDestinationId): void {
  if (id === 'tasks' && !PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) {
    return
  }
  if (id === 'automations' && !PERSONAL_PHASE1_SURFACES.automations) {
    return
  }
  if (id === 'plugins' && !PERSONAL_PHASE1_SURFACES.plugins) {
    return
  }
  if (id === 'mobile' && !PERSONAL_PHASE1_SURFACES.mobileRemoteControl) {
    return
  }
  if (id === 'artifacts' && !PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    return
  }
  navigateFromRail(() => {
    if (useAppStore.getState().activeView === 'settings') {
      useAppStore.getState().closeSettingsPage()
    }
    const state = useAppStore.getState()
    if (state.activeView === id) {
      return
    }
    DESTINATION_OPEN[id](state)
  })
}
