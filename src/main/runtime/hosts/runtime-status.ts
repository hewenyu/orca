import { localDesktopCapability } from '../local-desktop-surface'
import {
  MOBILE_HOST_ACCOUNT_SIGN_IN_RUNTIME_CAPABILITY,
  USAGE_POLLER_REQUIRED_CAPABILITIES
} from '../../../shared/remote-runtime/protocol/account-runtime-capabilities'
import {
  MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
  RUNTIME_CAPABILITIES,
  RUNTIME_PROTOCOL_VERSION
} from '../../../shared/remote-runtime/protocol/protocol-version'

import { SESSION_TABS_AUTHORITATIVE_INVENTORY_RUNTIME_CAPABILITY } from '../../../shared/remote-runtime/protocol/session-tabs-runtime-capabilities'
import { TERMINAL_PROMPT_DELIVERY_RUNTIME_CAPABILITY } from '../../../shared/terminal/runtime-policy/terminal-runtime-capabilities'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { isWindowsProcessStartTimeAvailable } from '../../windows/windows-process-table'
import { WORKTREE_CREATE_MIN_RETENTION_MS } from '../workspaces/creation/worktree-create-idempotency'

import { MACHINE_NAME_PUBLISH_WAIT_MS } from './platform-probe/runtime-machine-name'
import { darkSwitchRuntimeCapabilities } from '../construction/dark-switch-runtime-capabilities'
import { supportsDurableTerminalPromptDelivery } from '../terminal/input/durable-terminal-prompt-delivery-support'
import { RuntimeWorkspaceChangeEvents } from '../workspaces/catalog/runtime-workspace-change-events'
import { resolveAvailableWindowsTerminalShell } from '../../../shared/shell/launch/windows-terminal-shell'
import { readCachedGitBashAvailability } from '../../pty/shell-startup/git-bash'
import { buildRuntimeStatusDegradations } from './runtime-status-degradations'

export abstract class OrcaRuntimeWithGetStatus extends RuntimeWorkspaceChangeEvents {
  private cachedCapabilitiesMask = -1
  private cachedCapabilities: NonNullable<RuntimeStatus['capabilities']> | null = null
  private headlessServer = false

  /** Set once at startup by a host with no desktop app. */
  markHeadlessServer(): void {
    this.headlessServer = true
  }

  /** Sharing refusals name a headless server; null keeps a desktop's device wording. */
  publishingServerName(): string | null {
    return this.headlessServer ? this.readMachineName() : null
  }

  /** Graph readiness alone, for the small liveness probe a restarting CLI polls. */
  getGraphStatus(): RuntimeStatus['graphStatus'] {
    return this.graphStatus
  }

  getStatus(): RuntimeStatus {
    const hasRenderer = Boolean(this.hasAuthoritativeWindow())
    const disableAuthSessionTabs =
      process.env.ORCA_E2E_DISABLE_AUTHORITATIVE_SESSION_TABS_INVENTORY === '1'
    const durablePromptDelivery = supportsDurableTerminalPromptDelivery()
    const olderUnreadHost = process.env.ORCA_E2E_OLDER_UNREAD_HOST === '1'

    const settings = this.store?.getSettings?.()
    const floatingWorkspaceEnabled = settings?.floatingTerminalEnabled === true
    const capabilitiesMask =
      (disableAuthSessionTabs ? 1 : 0) | (durablePromptDelivery ? 2 : 0) | (olderUnreadHost ? 4 : 0)

    let capabilities = this.cachedCapabilities
    if (capabilities === null || capabilitiesMask !== this.cachedCapabilitiesMask) {
      capabilities = RUNTIME_CAPABILITIES.filter(
        (capability) =>
          localDesktopCapability(capability) &&
          (!disableAuthSessionTabs ||
            capability !== SESSION_TABS_AUTHORITATIVE_INVENTORY_RUNTIME_CAPABILITY) &&
          (capability !== TERMINAL_PROMPT_DELIVERY_RUNTIME_CAPABILITY || durablePromptDelivery) &&
          !USAGE_POLLER_REQUIRED_CAPABILITIES.has(capability) &&
          capability !== MOBILE_HOST_ACCOUNT_SIGN_IN_RUNTIME_CAPABILITY
      )
      capabilities.push(...darkSwitchRuntimeCapabilities().filter(localDesktopCapability))
      Object.freeze(capabilities)
      this.cachedCapabilitiesMask = capabilitiesMask
      this.cachedCapabilities = capabilities
    }

    // TEMPORARY compatibility field: older clients otherwise re-probe WSL capabilities indefinitely.
    const windowsProcessStartTimeAvailable =
      process.platform === 'win32' && isWindowsProcessStartTimeAvailable()
    const degradations = buildRuntimeStatusDegradations(
      this,
      null,
      this.canRecoverPersistentLocalPtysFn
    )
    const gitBashAvailable =
      process.platform === 'win32' ? readCachedGitBashAvailability() : undefined
    const configuredShell = settings?.terminalWindowsShell ?? null
    const terminalWindowsShell =
      resolveAvailableWindowsTerminalShell(configuredShell, gitBashAvailable) ?? null
    const peerFingerprint = this.agentProjections.readPeerFingerprint()
    return {
      runtimeId: this.runtimeId,
      rendererGraphEpoch: this.rendererGraphEpoch,
      graphStatus: this.graphStatus,
      authoritativeWindowId: this.authoritativeWindowId,
      desktopWindowStatus: hasRenderer ? 'available' : this.getDesktopWindowStatusFn(),
      liveTabCount: this.tabs.size,
      liveLeafCount: this.leaves.size,
      runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION,
      minCompatibleRuntimeClientVersion: MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
      capabilities,
      ...(degradations ? { degradations } : {}),
      worktreeCreateIdempotency: { dedupeTtlMs: WORKTREE_CREATE_MIN_RETENTION_MS },
      ...(windowsProcessStartTimeAvailable ? { windowsProcessStartTimeAvailable } : {}),
      hostPlatform: process.platform,
      machineName: this.readMachineName(),
      ...(this.headlessServer ? { headlessServer: true as const } : {}),
      ...(peerFingerprint ? { peerFingerprint } : {}),
      terminalWindowsShell,
      ...(gitBashAvailable !== undefined ? { gitBashAvailable } : {}),
      floatingWorkspaceEnabled,
      protocolVersion: RUNTIME_PROTOCOL_VERSION,
      minCompatibleMobileVersion: MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION
    }
  }

  readMachineName(): string {
    return this.machineName.read()
  }

  readPairedDeviceName(deviceId: string): string | null {
    return this.getPairedDeviceNameFn(deviceId)
  }

  /** Bound machine-name lookup; slow lookups temporarily publish hostname, then their result on the next read. */
  machineNameReady(): Promise<void> {
    return this.machineName.readyWithin(MACHINE_NAME_PUBLISH_WAIT_MS)
  }
}
