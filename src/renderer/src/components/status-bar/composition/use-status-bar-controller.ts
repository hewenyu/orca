import { runWithFinally } from '@/lib/run-with-finally'
import { useEffect, useRef, useState } from 'react'
import { useFloatingWorkspaceShortcutLabel } from '@/lib/keyboard/with-shortcut-hint'
import { useAppStore } from '../../../store/index'
import { useAppStoreKey, useAppStoreKeyWhen } from '@/store/use-app-store-keys'
import { selectFloatingWorkspaceHasUnread } from '../../../store/workspaces/floating/floating-workspace-unread-selector'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import { normalizeUsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { normalizeStatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import {
  getUsageProviderAccountsSectionId,
  usageRowSignInOpensSettings
} from '../usage/usage-provider-settings-target'
import { useStatusBarMenuFocusHandoff } from '../usage/status-bar-menu-handoff'
import { CLOSE_ALL_CONTEXT_MENUS_EVENT } from '@/lib/overlay-interaction/close-all-context-menus'
import {
  getUsageOwnerHostScope,
  useOwnerUsageRateLimits
} from '../usage/use-owner-usage-rate-limits'
import { useProviderUsageRefresh } from '../usage/UsageRefreshButton'
import { useUsageMachine } from '../usage/use-usage-host-options'
import { resolveStatusBarUsageView } from './status-bar-usage-view'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'

const EMPTY_RATE_LIMITS = createEmptyRateLimitState()

export function useStatusBarController(floatingTerminalOpen: boolean) {
  const t = useTranslate()
  const usageEnabled = PERSONAL_PHASE1_SURFACES.aiProviderAccounts
  const floatingTerminalShortcut = useFloatingWorkspaceShortcutLabel('floatingTerminal.toggle')
  const localRateLimits = useAppStoreKeyWhen(
    usageEnabled,
    'rateLimits',
    (rateLimits) => rateLimits,
    EMPTY_RATE_LIMITS
  )
  // Why: with a remote account owner the agents run there, so its usage is the one to show.
  const usageMachine = useUsageMachine(usageEnabled, usageEnabled)
  const ownerUsage = useOwnerUsageRateLimits(
    localRateLimits,
    usageMachine.pickedHostId,
    usageEnabled
  )
  const { rateLimits, remoteOwner, refreshRemote } = ownerUsage
  const remoteOwned = remoteOwner !== null
  const settings = useAppStoreKey('settings')
  const refreshRateLimits = appStoreActions.refreshRateLimits
  const refreshProviderUsage = appStoreActions.refreshProviderUsage
  const openSettingsTarget = appStoreActions.openSettingsTarget
  const openSettingsPage = appStoreActions.openSettingsPage
  const usagePercentageDisplay = normalizeUsagePercentageDisplay(
    useAppStoreKey('usagePercentageDisplay')
  )
  const statusBarUsageMode = normalizeStatusBarUsageMode(useAppStoreKey('statusBarUsageMode'))
  const [usageMenuOpen, setUsageMenuOpen] = useState(false)
  const usageMenuFocusHandoff = useStatusBarMenuFocusHandoff()
  const statusBarVisible = useAppStoreKey('statusBarVisible')
  const statusBarItems = useAppStoreKey('statusBarItems')
  const recordFeatureInteraction = appStoreActions.recordFeatureInteraction
  // Why: reuse the floating-button's unread dot so activity shows for either trigger location (see FloatingTerminalToggleButton).
  const hasFloatingUnread = useAppStore(selectFloatingWorkspaceHasUnread)
  const floatingTerminalEnabled = settings?.floatingTerminalEnabled === true
  const floatingTerminalTriggerLocation =
    settings?.floatingTerminalTriggerLocation ?? 'floating-button'
  // Why: gate per-CLI bars on PATH detection so an uninstalled agent isn't shown a noisy empty bar (auto re-shows when installed).
  const localDetectedAgentIds = useAppStoreKey('detectedAgentIds')
  // Why: PATH detection describes this viewer, not the remote host whose bars are shown.
  const detectedAgentIds = remoteOwned ? null : localDetectedAgentIds
  const { ensureDetectedAgents, toggleStatusBarItem, refreshDetectedAgents } = appStoreActions
  // Why: pet segment is driven purely by experimentalPet, not statusBarItems, to avoid double-toggling the surface (see design doc).
  const petEnabled = useAppStoreKey('settings', (settings) => settings?.experimentalPet === true)
  const usageEmptyStateDismissed = useAppStoreKey('usageEmptyStateDismissed')
  const mountedRef = useRef(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPoint, setMenuPoint] = useState({ x: 0, y: 0 })
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  useEffect(() => {
    if (!menuOpen) {
      return
    }
    const closeMenu = (): void => setMenuOpen(false)
    window.addEventListener(CLOSE_ALL_CONTEXT_MENUS_EVENT, closeMenu)
    return () => window.removeEventListener(CLOSE_ALL_CONTEXT_MENUS_EVENT, closeMenu)
  }, [menuOpen])
  useEffect(() => {
    void ensureDetectedAgents()
  }, [ensureDetectedAgents])

  const hostScope = usageEnabled ? getUsageOwnerHostScope(remoteOwner) : null
  const { handleRefreshProvider, isProviderRefreshing: isProviderRefreshInFlight } =
    useProviderUsageRefresh({
      canRefresh: usageEnabled && hostScope !== null,
      isAllRefreshing: isRefreshing,
      refreshRemote,
      refreshLocal: refreshProviderUsage
    })

  if (!statusBarVisible) {
    return null
  }

  const { showClaude, showCodex, rosterProviders, usageSurface, anyFetching } =
    resolveStatusBarUsageView({
      enabled: usageEnabled,
      rateLimits,
      settings,
      remoteOwned,
      isWslOwner: remoteOwner?.wslDistro !== undefined,
      detectedAgentIds,
      statusBarItems,
      pickedHostId: usageMachine.pickedHostId
    })
  const showSsh =
    PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch && statusBarItems.includes('ssh')
  const showResourceUsage = statusBarItems.includes('resource-usage')
  const showPorts = statusBarItems.includes('ports')
  const showGitBlame = statusBarItems.includes('git-blame')
  const showFloatingTerminalToggle =
    floatingTerminalEnabled && floatingTerminalTriggerLocation === 'status-bar'
  const hasVisibleUsageMeters = rosterProviders.length > 0
  const anyVisible = hasVisibleUsageMeters || showResourceUsage
  const showEmptyUsageCta = usageEnabled && usageSurface === 'empty' && !usageEmptyStateDismissed

  const floatingTerminalActionLabel = floatingTerminalOpen
    ? t('auto.components.status.bar.floatingWorkspace.minimize', 'Minimize Floating Workspace')
    : t('auto.components.status.bar.floatingWorkspace.show', 'Show Floating Workspace')
  const showFloatingWorkspaceAttentionDot = !floatingTerminalOpen && hasFloatingUnread

  const isProviderRefreshing = (provider: ProviderRateLimits['provider']): boolean =>
    isProviderRefreshInFlight(
      provider,
      rosterProviders.find((entry) => entry.provider === provider)?.status
    )
  const handleRefresh = async (): Promise<void> => {
    if (isRefreshing || !hostScope) {
      return
    }
    const displayedAccounts = (['claude', 'codex'] as const).filter((provider) =>
      provider === 'claude' ? showClaude : showCodex
    )
    setIsRefreshing(true)
    await runWithFinally(
      () =>
        Promise.all([
          (refreshRemote ?? refreshRateLimits)(displayedAccounts),
          refreshDetectedAgents(undefined, { wakeWslDistro: true, userInitiated: true })
        ]),
      () => {
        if (mountedRef.current) {
          setIsRefreshing(false)
        }
      }
    )
  }
  const handleUsageDetails = (): void => {
    if (!PERSONAL_PHASE1_SURFACES.statsPage || !hostScope) {
      return
    }
    setUsageMenuOpen(false)
    openSettingsTarget({ pane: 'stats', repoId: null, hostScope })
    openSettingsPage()
  }
  const handleOpenProviderAccounts = (provider: ProviderRateLimits['provider'] | null): void => {
    if (!usageEnabled || !hostScope) {
      return
    }
    const sectionId = provider ? getUsageProviderAccountsSectionId(provider) : null
    // Why: a placeholder for a CLI-owned provider still leads to the host's accounts.
    if (provider && !sectionId && !remoteOwner) {
      return
    }
    setUsageMenuOpen(false)
    openSettingsTarget({
      pane: 'accounts',
      repoId: null,
      hostScope,
      ...(sectionId ? { sectionId } : {})
    })
    openSettingsPage()
  }
  const canSignInFromUsageRow = (provider: ProviderRateLimits['provider']): boolean =>
    hostScope !== null && usageRowSignInOpensSettings(provider, settings)
  const handleUsageMenuOpenChange = (nextOpen: boolean): void => {
    if (nextOpen) {
      usageMenuFocusHandoff.reset()
      recordFeatureInteraction('usage-tracking')
    }
    setUsageMenuOpen(nextOpen)
  }

  return {
    anyFetching,
    anyVisible,
    canSignInFromUsageRow,
    detectedAgentIds,
    floatingTerminalActionLabel,
    floatingTerminalShortcut,
    handleManageAccounts: () => handleOpenProviderAccounts(null),
    handleOpenProviderAccounts,
    handleRefresh,
    handleRefreshProvider,
    handleUsageDetails,
    handleUsageMenuOpenChange,
    hasVisibleUsageMeters,
    isEmptyUsageState: usageSurface === 'empty',
    isProviderRefreshing,
    isRefreshing,
    menuOpen,
    menuPoint,
    ownerUsage,
    petEnabled,
    recordFeatureInteraction,
    remoteOwner,
    rosterProviders,
    setMenuOpen,
    setMenuPoint,
    showEmptyUsageCta,
    showFloatingTerminalToggle,
    showFloatingWorkspaceAttentionDot,
    showGitBlame,
    showPorts,
    showResourceUsage,
    showSsh,
    statusBarItems,
    statusBarUsageMode,
    toggleStatusBarItem,
    usageMachine,
    usageSurface,
    usageMenuFocusHandoff,
    usageMenuOpen,
    usagePercentageDisplay
  }
}

export type StatusBarController = NonNullable<ReturnType<typeof useStatusBarController>>
