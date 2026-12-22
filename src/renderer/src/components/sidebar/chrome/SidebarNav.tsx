import React from 'react'
import { BookOpen, CalendarClock, Search } from 'lucide-react'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { cn } from '@/lib/class-names'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { HideSidebarMenu, SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { WorktreeJumpPalette } from '@/components/worktree-jump/worktree-jump-palette-preload'
import { useTranslate } from '@/i18n/use-translate'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { selectAppRailVisible } from '../../app-rail/app-rail-layout'
import { useCurrentWindowProjectClaim } from '@/lib/workspace/ownership/window-ownership-client'
import { findProjectWindowRepo } from '@/lib/workspace/creation/project-window-create-target'
import { appStoreActions } from '@/store/actions'

export function shouldShowAutomationsButton(
  settings: Partial<Pick<GlobalSettings, 'showAutomationsButton'>> | null | undefined
): boolean {
  return settings?.showAutomationsButton !== false
}

export function shouldShowArtifactsButton(
  _settings: Partial<Pick<GlobalSettings, 'showArtifactsButton'>> | null | undefined
): boolean {
  return false
}

export function shouldShowSkillsButton(
  settings:
    | Partial<Pick<GlobalSettings, 'showSkillsButton' | 'skillsPageAvailable'>>
    | null
    | undefined
): boolean {
  return settings?.skillsPageAvailable === true && settings.showSkillsButton === true
}

export function shouldShowAgentDashboardButton(
  settings: Partial<Pick<GlobalSettings, 'experimentalAgentDashboardPopout'>> | null | undefined
): boolean {
  return settings?.experimentalAgentDashboardPopout === true
}

const AgentDashboardSidebarEntry = lazyWithRetry(
  () => import('../../dashboard/sidebar/AgentDashboardSidebarEntry')
)
const LazySidebarTaskNavButton = lazyWithRetry(
  () =>
    import('./SidebarTaskNavButton').then((module) => ({
      default: module.SidebarTaskNavButton
    })),
  { reloadKey: 'sidebar-task-nav-button' }
)

const SidebarNav = React.memo(function SidebarNav({
  projectScoped = false
}: {
  projectScoped?: boolean
}) {
  const t = useTranslate()
  const projectClaim = useCurrentWindowProjectClaim()
  const repos = useAppStoreKey('repos')
  const projectName = React.useMemo(() => {
    if (!projectScoped || !projectClaim) {
      return null
    }
    return findProjectWindowRepo(repos, projectClaim)?.displayName ?? projectClaim.repoId
  }, [projectClaim, projectScoped, repos])
  const worktreePaletteShortcutCombos = useShortcutKeyComboDetails('worktree.palette')
  const openAutomationsPage = appStoreActions.openAutomationsPage
  const openSkillsPage = appStoreActions.openSkillsPage
  const openModal = appStoreActions.openModal
  const updateSettings = appStoreActions.updateSettings
  const activeView = useAppStoreKey('activeView')
  const showAgentDashboardButton = useAppStoreKey('settings', (settings) =>
    shouldShowAgentDashboardButton(settings)
  )
  const showAutomationsButton = useAppStoreKey('settings', (settings) =>
    shouldShowAutomationsButton(settings)
  )
  const showSkillsButton = useAppStoreKey('settings', (settings) =>
    shouldShowSkillsButton(settings)
  )
  const automationsActive = activeView === 'automations'
  const appRailVisible = useAppStore(selectAppRailVisible)
  const skillsActive = activeView === 'skills'
  const hideAutomationsButton = React.useCallback(() => {
    void updateSettings({ showAutomationsButton: false })
  }, [updateSettings])
  const hideSkillsButton = React.useCallback(() => {
    void updateSettings({ showSkillsButton: false })
  }, [updateSettings])

  return (
    <div
      className="flex flex-col gap-0.5 px-2 pt-2 pb-1"
      data-contextual-tour-target="sidebar-navigation"
    >
      <button
        type="button"
        onClick={() => openModal('worktree-palette')}
        onPointerEnter={WorktreeJumpPalette.preload}
        onFocus={WorktreeJumpPalette.preload}
        aria-label={
          projectName
            ? t('sidebar.projectWindow.searchProject', 'Search {{project}}', {
                project: projectName
              })
            : t('auto.components.sidebar.SidebarNav.0c3395fd32', 'Search worktrees')
        }
        className="group flex w-full items-center gap-2 rounded-md bg-worktree-sidebar-foreground/5 px-2 py-1.5 text-left text-[13px] font-medium tracking-tight text-worktree-sidebar-foreground/60 transition-colors hover:bg-worktree-sidebar-foreground/8"
      >
        <Search
          className={`size-4 shrink-0 ${SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME}`}
          strokeWidth={1.75}
        />
        <span className="min-w-0 flex-1 truncate">
          {projectName
            ? t('sidebar.projectWindow.searchProject', 'Search {{project}}', {
                project: projectName
              })
            : t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
        </span>
        <span className="pointer-events-none hidden shrink-0 items-center gap-1 group-hover:flex group-focus-within:flex">
          {worktreePaletteShortcutCombos.map((combo) => (
            <ShortcutKeyCombo
              key={combo.keys.join('-')}
              keys={combo.keys}
              doubleTap={combo.doubleTap}
              className="inline-flex gap-0.5"
              keyCapClassName="min-w-4 border-worktree-sidebar-border/80 bg-worktree-sidebar-foreground/8 px-1 py-px text-[9px] text-worktree-sidebar-foreground/55 shadow-none"
              separatorClassName="text-[9px] text-worktree-sidebar-foreground/45"
            />
          ))}
        </span>
      </button>
      {projectScoped ? null : (
        <>
          {appRailVisible ? null : (
            <React.Suspense fallback={null}>
              <LazySidebarTaskNavButton />
            </React.Suspense>
          )}
          {showSkillsButton && !appRailVisible ? (
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <button
                  type="button"
                  onClick={openSkillsPage}
                  aria-current={skillsActive ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
                    skillsActive
                      ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                      : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
                  )}
                >
                  <BookOpen
                    className={cn(
                      'size-4 shrink-0',
                      !skillsActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                    )}
                    strokeWidth={skillsActive ? 2.25 : 1.75}
                  />
                  <span className="flex-1">
                    {t('auto.components.sidebar.SidebarNav.skills', 'Skills')}
                  </span>
                </button>
              </ContextMenuTrigger>
              <HideSidebarMenu onHide={hideSkillsButton} />
            </ContextMenu>
          ) : null}
          {showAutomationsButton && !appRailVisible ? (
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <button
                  type="button"
                  onClick={openAutomationsPage}
                  aria-current={automationsActive ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
                    automationsActive
                      ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                      : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
                  )}
                >
                  <CalendarClock
                    className={cn(
                      'size-4 shrink-0',
                      !automationsActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                    )}
                    strokeWidth={automationsActive ? 2.25 : 1.75}
                  />
                  <span className="flex-1">
                    {t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')}
                  </span>
                </button>
              </ContextMenuTrigger>
              <HideSidebarMenu onHide={hideAutomationsButton} />
            </ContextMenu>
          ) : null}
          {showAgentDashboardButton ? (
            <React.Suspense fallback={null}>
              <AgentDashboardSidebarEntry />
            </React.Suspense>
          ) : null}
        </>
      )}
    </div>
  )
})

export default SidebarNav
