import { app, session } from 'electron'
import { configureMacMenuDeadKeyGuard } from '../menu/macos-menu-dead-key'
import * as activation from '../window/activation/foreground-activation-policy'
import { applyElectronProxySettings } from '../network/proxy-settings'
import { installElectronProxyRequestGuard } from '../network/electron-proxy-request-guard'
import { handleElectronProxyLogin } from '../network/electron-proxy-credentials'
import { setNodeDistMirrorSettingReader } from '../node-runtime/node-dist-mirror-setting'
import { installMainThreadHangWatchdog } from '../hang-watchdog/main-thread-hang-watchdog'
import { preservePreviousHangDetection } from '../hang-watchdog/previous-hang-detection'
import { ensureActiveOrcaProfile } from '../orca-profiles/profile-index-store'
import { initializeTeamCapabilities } from '../orca-profiles/cloud-auth/initialize-team-capabilities'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import { prepareFirstRunEducationState } from './profile-startup/onboarding-settlement'
import { createProfileStateStoreForStartup } from '../persistence/profile-state/startup/profile-state-startup-authority'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { scheduleSecretProtectionGapReport } from '../host/deferred-secret-protection-report'
import { scheduleWindowsToastActivatorRegistration } from '../ipc/notifications/windows-toast-activator-registration'
import { neutralizeLegacyTerminalShimDir } from '../pty/shell-startup/legacy-terminal-shim-dir'
import { configureWindowsHostGitEnvironmentReadiness } from '../git/command-runner/host-routing/windows-host-git-environment'
import { setDefaultWslDistroOverride } from '../git/command-runner/host-routing/wsl-command-resolution'
import * as LazyWslHookRelay from '../agent-hooks/wsl-relay/lazy-wsl-hook-relay'
import { applyAppIcon } from '../window/desktop-integration/app-icon'
import { installPreviewProtocolHandlers } from './preview-protocol-handlers'
import { registerLazyDocPreviewGrantHandlers } from '../ipc/register-lazy-doc-preview-grant-handlers'
import { logStartupMilestone } from './diagnostics/startup-diagnostics'
import { writeHttp1CompatibilityMarker } from './network-compatibility/http1-compatibility-marker'
import { mainProcessState as state } from './main-process-state'
import { createStoreNativeSettingsProjection } from '../core-desktop/native-settings-projection'
import { followNativeSettingChanges } from './native-setting-subscriptions'
import { updateGpuAccelerationAboutPanel } from './gpu-recovery/gpu-lifecycle'
import { agentHookServer } from '../agent-hooks/server/agent-hook-server'
import { isAgentStatusHooksEnabled } from '../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { reportProfileStateWriteFailure } from './profile-startup/profile-state-write-failure'
import { reportProfileStateSaveDelay } from './profile-startup/profile-state-save-delay'
import { getWindowsNotificationAppUserModelId } from '../notifications/windows-notification-app-user-model-id'

export async function initializeReadyFoundation(): Promise<void> {
  logStartupMilestone('app-ready')
  configureMacMenuDeadKeyGuard()
  // Background automation and a windowless serve must not claim the macOS Dock/menu bar.
  activation.applyBackgroundActivationPolicy({
    serveWithoutDesktopWindow: state.isServeMode,
    warn: console.warn
  })
  installElectronProxyRequestGuard(session.defaultSession)
  app.on('login', (event, webContents, details, authInfo, callback) => {
    handleElectronProxyLogin(
      event,
      webContents,
      details,
      authInfo,
      callback,
      session.defaultSession
    )
  })
  const canonicalUserDataPath = getCanonicalUserDataPath()
  preservePreviousHangDetection(canonicalUserDataPath)
  const hangWatchdog = installMainThreadHangWatchdog({ userDataPath: canonicalUserDataPath })
  app.on('certificate-error', (_event, _webContents, _url, _error, _certificate, callback) => {
    callback(false)
  })
  const identity = state.devInstanceIdentity
  if (!identity) {
    throw new Error('Development identity is unavailable')
  }
  if (process.platform === 'win32') {
    app.setAppUserModelId(getWindowsNotificationAppUserModelId())
  }
  scheduleWindowsToastActivatorRegistration()
  // Post-ready naming preserves packaged Keychain identity; dev already renamed before ready.
  app.setName(identity.appName)
  // Older builds put an unread count on the dock icon; clear any that is still showing.
  if (process.platform === 'darwin') {
    app.dock?.setBadge('')
  }
  updateGpuAccelerationAboutPanel()
  if (state.isServeMode) {
    // Profile loading can decrypt and hang; fence unreachable keychains first.
    const { withholdUnreachableKeychainForServe } = await import('../host/serve-keychain-guard')
    await withholdUnreachableKeychainForServe({
      usesMockKeychain: app.commandLine.hasSwitch('use-mock-keychain')
    })
  }
  // Managed WSL launchers live outside the bundle; reconcile launcher/bridge compatibility after app updates.
  if (process.platform === 'win32' && app.isPackaged) {
    state.managedWslCliReconciliationStatus = 'pending'
    state.managedWslCliReconciliationReady =
      import('../cli/wsl/wsl-cli-registration-reconciliation')
        .then(async ({ logWslCliReconciliationResults, reconcileManagedWslCliRegistrations }) => {
          const results = await reconcileManagedWslCliRegistrations({
            isPackaged: app.isPackaged,
            userDataPath: canonicalUserDataPath,
            appVersion: app.getVersion()
          })
          logWslCliReconciliationResults(results)
          state.managedWslCliReconciliationStatus = 'settled'
        })
        .catch((error) => {
          state.managedWslCliReconciliationStatus = 'failed'
          console.warn(
            '[wsl-cli] Managed registration reconciliation discovery failed:',
            error instanceof Error ? error.message : String(error)
          )
        })
    const { createWslCliReconciliationStartupBarrier } =
      await import('./wsl-startup/wsl-cli-reconciliation-startup-barrier')
    state.managedWslCliStartupBarrierReady = createWslCliReconciliationStartupBarrier(
      state.managedWslCliReconciliationReady
    )
  } else {
    state.managedWslCliReconciliationStatus = 'settled'
    state.managedWslCliReconciliationReady = Promise.resolve()
    state.managedWslCliStartupBarrierReady = Promise.resolve()
  }
  const profile = ensureActiveOrcaProfile()
  state.activeOrcaProfile = profile
  await initializeTeamCapabilities(getProfileUserDataPath(), profile.profile)
  const profileState = await createProfileStateStoreForStartup({
    userDataPath: getProfileUserDataPath(),
    dataFile: profile.dataFile,
    databaseFile: profile.stateDatabaseFile,
    profileId: profile.profile.id,
    runtime: 'desktop',
    onboardingAgentSurfaceLaunch: activation.isBackgroundLaunch() ? 'background' : 'interactive',
    initializeHomeWorkspace: !state.isServeMode,
    storageAuthority: state.isServeMode ? 'runtime' : 'desktop',
    onPersistenceFailure: reportProfileStateWriteFailure,
    onPersistenceSaveDelayChanged: reportProfileStateSaveDelay
  })
  state.profileStateStartup = {
    backend: profileState.backend,
    classification: profileState.classification,
    runtime: 'desktop',
    migrated: profileState.migrated
  }
  const store = profileState.store
  state.store = store
  const nativeSettings = createStoreNativeSettingsProjection(store)
  state.nativeSettings = nativeSettings
  hangWatchdog?.setMenuBarIconSetting(nativeSettings.getSettings().showMenuBarIcon !== false)
  setNodeDistMirrorSettingReader(() => store.getSettings().nodeDistMirrorUrl)
  state.wslMoveStartupRewriteReady = Promise.resolve()
  // Publish proxy readiness before guarding default-session requests; network awaits it, while window creation can proceed.
  state.initialProxyApplicationReady = applyElectronProxySettings(
    nativeSettings.getSettings()
  ).then(
    (result) => {
      if (result.source === 'invalid-settings') {
        // STA-3442: log invalid configured proxies so DIRECT fallback is diagnosable.
        console.warn('[proxy] persisted proxy settings are invalid; using direct networking')
      }
    },
    () => {
      console.warn('[proxy] Failed to apply network proxy settings')
    }
  )
  installElectronProxyRequestGuard(session.defaultSession)
  void state.initialProxyApplicationReady.then(async () => {
    if (app.isPackaged) {
      const { scheduleBunAotPolicyLiveUpdates } =
        await import('../runtime/bun-aot-runtime-early-safety')
      scheduleBunAotPolicyLiveUpdates({
        store,
        appVersion: app.getVersion(),
        isPackaged: true,
        onWillQuit: (cleanup) => app.once('will-quit', cleanup)
      })
    }
  })
  // Wait for profile-sidecar location, then defer potentially blocking OS-keyring probes past first paint (STA-5765).
  scheduleSecretProtectionGapReport({
    dataFile: profile.dataFile,
    force: process.env.ORCA_ALWAYS_REPORT_SECRET_PROTECTION === '1',
    deferUntilFirstWindow: !state.isServeMode,
    skipInDevelopment: !app.isPackaged
  })
  // Neutralize legacy shims before PTY handlers, including headless serve which never opens a main window.
  neutralizeLegacyTerminalShimDir(app.getPath('userData'))
  const applyWindowsShellPath = (settings: ReturnType<typeof store.getSettings>): void => {
    const hydration = state.windowsShellPathHydration
    if (!hydration) {
      return
    }
    const { terminalWindowsShell: shell, terminalWindowsPowerShellImplementation: ps } = settings
    if (app.isPackaged) {
      void hydration.hydrate(shell, ps)
    } else {
      hydration.configure(shell, ps)
    }
  }
  if (process.platform === 'win32') {
    const { createWindowsShellPathHydration } =
      await import('./shell-environment/windows-shell-path-hydration')
    const windowsShellPathHydration = createWindowsShellPathHydration()
    state.windowsShellPathHydration = windowsShellPathHydration
    configureWindowsHostGitEnvironmentReadiness(windowsShellPathHydration.whenReady)
    applyWindowsShellPath(store.getSettings())
  } else {
    state.windowsShellPathHydration = null
    configureWindowsHostGitEnvironmentReadiness(null)
  }
  LazyWslHookRelay.setWslHookRelaySettingsResolver(() => state.store?.getSettings() ?? null)
  logStartupMilestone('store-loaded')
  // Refresh the tiny pre-ready marker so next launch avoids reparsing settings.
  writeHttp1CompatibilityMarker(
    canonicalUserDataPath,
    nativeSettings.getSettings().electronHttp1CompatibilityMode === true,
    profile.profile.id
  )
  setDefaultWslDistroOverride(store.getSettings().terminalWindowsWslDistro ?? null)
  followNativeSettingChanges(nativeSettings, {
    canonicalUserDataPath,
    profileId: profile.profile.id,
    hangWatchdog
  })
  store.onSettingsChanged((updates, settings) => {
    if ('terminalWindowsWslDistro' in updates) {
      setDefaultWslDistroOverride(settings.terminalWindowsWslDistro ?? null)
    }
    if (
      ('terminalWindowsShell' in updates || 'terminalWindowsPowerShellImplementation' in updates) &&
      process.platform === 'win32'
    ) {
      applyWindowsShellPath(settings)
    }
    if ('agentStatusHooksEnabled' in updates) {
      agentHookServer.setStatusHooksEnabled(isAgentStatusHooksEnabled(settings))
      // The ensure gate blocks only new relays; stop live guests/timers on disable and resume on enable for existing panes.
      if (isAgentStatusHooksEnabled(settings)) {
        LazyWslHookRelay.resumeLoadedWslHookRelays()
      } else {
        LazyWslHookRelay.disposeLoadedWslHookRelays({ permanent: false })
      }
    }
  })
  applyAppIcon(nativeSettings.getSettings().appIcon)
  await prepareFirstRunEducationState(store, {
    isDev: !app.isPackaged,
    isServeMode: state.isServeMode
  })
  installPreviewProtocolHandlers()
  registerLazyDocPreviewGrantHandlers()
}
