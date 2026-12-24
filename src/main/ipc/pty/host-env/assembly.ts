import {
  applyClaudeAgentViewEnv,
  applyClaudeHookPluginEnv,
  applyWslClaudeAgentViewEnv,
  stripInheritedClaudePluginDir
} from './claude-agent-view'
import { resolveSetupAgentSequenceLaunchCommand } from '../../../../shared/agent-launch/startup/setup-agent-sequencing'
import {
  detectExplicitPiAgentKindFromCommand,
  isPiCompatibleAgentType
} from '../../../../shared/agent-launch/catalog/pi-agent-kind'
import { applyTerminalGitCredentialPromptGuard } from '../../../../shared/shell/launch/terminal-git-credential-guard'
import { agentHookServer } from '../../../agent-hooks/server/agent-hook-server'
import { getLoadedWslHookRelayManager } from '../../../agent-hooks/wsl-relay/lazy-wsl-hook-relay'
import { wslInteropHealthMonitor } from '../../../wsl/execution/wsl-runner'
import {
  prependOrcaCliDirToChildPath,
  recordWindowsPtyCliPathPrefix
} from '../../../cli/launchers/orca-cli-child-path'
import { appendAgentFallbackDirsToChildPath } from '../../../managed-agent-cli/managed-agent-cli-registry'
import { resolveTerminalBrowserCommand } from './terminal-browser-command'
import { getManagedWslCliDir, getWslCliCommandName } from '../../../cli/wsl/wsl-managed-cli'
import { stripLegacyTerminalShimEnv } from '../../../pty/shell-startup/legacy-terminal-shim-dir'
import { mergePersistedWindowsPath } from '../../../pty/environment/windows-environment-path'
import { resolveCodexShellLaunchPreflightCommand } from '../../../pty/shell-startup/codex-shell-launch-preflight'
import { scheduleCodexHookReconcile } from '../../../codex/hooks/reconciliation/codex-hook-reconcile'
import { buildConfiguredProxyEnv } from '../../../../shared/network/network-proxy'
import { PERSONAL_BRAND } from '../../../../shared/app-lifecycle/identity/personal-brand'
import { isSupportedPersonalTuiAgent } from '../../../../shared/personal/phase1-surface-policy'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { BuildPtyHostEnvOptions } from './types'
import { stripInheritedOrcaCodexHomeOverride } from './codex-home'
import { clearPiAgentShadowEnv } from './pi-agent'
import { restoreOrStripOverlayEnv } from '../../../../shared/agent-launch/startup/agent-overlay-env'
import { AGENT_HOOK_RUNTIME_ENV_KEYS } from './spawn-env-keys'
import { CLAUDE_HOOK_PLUGIN_DIR_ENV } from '../../../../shared/agent-hook-listener/providers/claude/claude-hook-plugin'
import { applyManagedDataAccountEnvironment } from '../../../managed-data-accounts/launch-environment'
import { applyOpenCodeStatusPluginEnv, captureOpenCodeSourceConfig } from './opencode-config'
import { applyRemoteViewerClipboardEnv } from './remote-viewer-clipboard-env'

/** Mutate host-local PTY environment only for local execution; SSH cannot use these loopback endpoints or filesystem paths. */
export function buildPtyHostEnv(
  id: string,
  baseEnv: Record<string, string>,
  opts: BuildPtyHostEnvOptions
): Record<string, string> {
  mergePersistedWindowsPath(baseEnv)
  Object.assign(baseEnv, buildConfiguredProxyEnv(opts.networkProxySettings))

  const openCodeConfig = captureOpenCodeSourceConfig(baseEnv, opts.userDataPath)
  const launchCommandHint = resolveSetupAgentSequenceLaunchCommand(baseEnv, opts.launchCommand)
  applyManagedDataAccountEnvironment(baseEnv, { ...opts, launchCommand: launchCommandHint })
  applyClaudeAgentViewEnv(baseEnv, opts)
  const explicitPiAgentKind = isPiCompatibleAgentType(opts.launchAgent)
    ? opts.launchAgent
    : opts.launchAgent === undefined
      ? detectExplicitPiAgentKindFromCommand(launchCommandHint)
      : null

  // Unattended agents must fail instead of waiting on OS credential prompts.
  applyTerminalGitCredentialPromptGuard(baseEnv, {
    launchCommand: launchCommandHint,
    isUnattended: opts.launchAgent !== undefined,
    deferGitConfigGuardToHost: opts.deferGitConfigGuardToDaemon
  })

  const hooksEnabledFor = (agent: Parameters<typeof isTuiAgentEnabled>[0]) =>
    isSupportedPersonalTuiAgent(agent) &&
    opts.agentStatusHooksEnabled &&
    isTuiAgentEnabled(agent, opts.disabledTuiAgents)

  const openCodeAgent = applyOpenCodeStatusPluginEnv(
    id,
    baseEnv,
    openCodeConfig,
    opts,
    launchCommandHint
  )
  // Older builds redirected MIMOCODE_HOME; a nested pane must not inherit that overlay.
  restoreOrStripOverlayEnv(baseEnv, {
    primary: 'MIMOCODE_HOME',
    overlay: 'ORCA_MIMOCODE_HOME',
    source: 'ORCA_MIMOCODE_SOURCE_HOME'
  })
  restoreOrStripOverlayEnv(baseEnv, {
    primary: 'MIMOCODE_CONFIG_DIR',
    overlay: 'ORCA_MIMOCODE_CONFIG_DIR',
    source: 'ORCA_MIMOCODE_SOURCE_CONFIG_DIR',
    preserveExplicitPrimary: true
  })

  // Remove inherited hook coordinates before injecting the owning pane's receiver.
  stripInheritedClaudePluginDir(baseEnv, CLAUDE_HOOK_PLUGIN_DIR_ENV)
  for (const key of AGENT_HOOK_RUNTIME_ENV_KEYS) {
    delete baseEnv[key]
  }
  if (opts.agentStatusHooksEnabled) {
    Object.assign(baseEnv, agentHookServer.buildPtyEnv())
    applyClaudeHookPluginEnv(baseEnv, opts)
    const wslHookRelay =
      opts.isWsl === true ? (opts.wslHookRelay ?? getLoadedWslHookRelayManager()) : null
    if (opts.isWsl === true && wslHookRelay) {
      // Windows loopback is outside WSL's NAT namespace; use the guest relay endpoint.
      const distro = opts.wslDistro ?? null
      const wslLaunchKind =
        explicitPiAgentKind === 'pi' || explicitPiAgentKind === 'omp'
          ? explicitPiAgentKind
          : undefined
      wslHookRelay.ensureForDistro(distro, opts.selectedCodexHomePath, wslLaunchKind)
      const guestEndpoint = wslHookRelay.getGuestEndpointFilePath(distro)
      if (guestEndpoint) {
        baseEnv.ORCA_AGENT_HOOK_ENDPOINT = guestEndpoint
      }
      applyWslClaudeAgentViewEnv(baseEnv, opts, wslHookRelay, distro)
      // OpenCode must load status hooks from its guest-resident overlay.
      const opencodeOverlayDir = openCodeAgent
        ? wslHookRelay.getOpenCodeOverlayDir(distro, openCodeAgent)
        : null
      if (opencodeOverlayDir) {
        baseEnv.OPENCODE_CONFIG_DIR = opencodeOverlayDir
        baseEnv.ORCA_OPENCODE_CONFIG_DIR = opencodeOverlayDir
        delete baseEnv.ORCA_OPENCODE_SOURCE_CONFIG_DIR
      } else {
        // Only guest overlays belong in WSL; otherwise let OpenCode use its guest config.
        delete baseEnv.OPENCODE_CONFIG_DIR
        delete baseEnv.ORCA_OPENCODE_CONFIG_DIR
        delete baseEnv.ORCA_OPENCODE_SOURCE_CONFIG_DIR
      }
    }
  }

  if (opts.agentStatusHooksEnabled) {
    clearPiAgentShadowEnv(baseEnv, 'pi')
    clearPiAgentShadowEnv(baseEnv, 'omp')
    clearPiAgentShadowEnv(baseEnv, 'prime-agent')
  } else {
    restoreOrStripOverlayEnv(baseEnv, {
      primary: 'PI_CODING_AGENT_DIR',
      overlay: 'ORCA_PI_CODING_AGENT_DIR',
      source: 'ORCA_PI_SOURCE_AGENT_DIR'
    })
    restoreOrStripOverlayEnv(baseEnv, {
      primary: 'PI_CODING_AGENT_DIR',
      overlay: 'ORCA_OMP_CODING_AGENT_DIR',
      source: 'ORCA_OMP_SOURCE_AGENT_DIR'
    })
    delete baseEnv.ORCA_OMP_STATUS_EXTENSION
    delete baseEnv.ORCA_PRIME_AGENT_SOURCE_AGENT_DIR
    delete baseEnv.ORCA_PRIME_AGENT_STATUS_EXTENSION
  }

  const wslHookRelay =
    opts.isWsl && opts.agentStatusHooksEnabled
      ? (opts.wslHookRelay ?? getLoadedWslHookRelayManager())
      : null
  if (wslHookRelay) {
    const distro = opts.wslDistro ?? null
    if (explicitPiAgentKind === 'pi') {
      const guestPiDir = wslHookRelay.getGuestAgentPath(distro, 'pi')
      if (guestPiDir) {
        baseEnv.ORCA_PI_SOURCE_AGENT_DIR = guestPiDir
      }
    } else if (explicitPiAgentKind === 'omp') {
      const guestOmpExtension = wslHookRelay.getGuestAgentPath(distro, 'omp')
      if (guestOmpExtension) {
        baseEnv.ORCA_OMP_STATUS_EXTENSION = guestOmpExtension
      }
    }
  }

  // Keep managed Codex home selection PTY-scoped across dev/prod instances.
  delete baseEnv.ORCA_CODEX_LAUNCH_PREFLIGHT
  if (opts.skipCodexHomeEnv) {
    delete baseEnv.CODEX_HOME
    delete baseEnv.ORCA_CODEX_HOME
  } else if (opts.selectedCodexHomePath) {
    baseEnv.CODEX_HOME = opts.selectedCodexHomePath
    // Startup files may re-export CODEX_HOME; wrappers restore this pane's selected runtime home.
    baseEnv.ORCA_CODEX_HOME = opts.selectedCodexHomePath
    const preflightCommand = resolveCodexShellLaunchPreflightCommand({
      hooksEnabled: hooksEnabledFor('codex'),
      isPackaged: opts.isPackaged,
      isWsl: opts.isWsl,
      managedHomePath: opts.selectedCodexHomePath,
      resourcesPath: opts.resourcesPath
    })
    if (preflightCommand) {
      baseEnv.ORCA_CODEX_LAUNCH_PREFLIGHT = preflightCommand
    }
  } else if (opts.stripInheritedOrcaCodexHome) {
    stripInheritedOrcaCodexHomeOverride(baseEnv)
  }

  if (!opts.isWsl) {
    // Native panes may run Codex later by typing it; recheck hooks against any updated Codex install.
    scheduleCodexHookReconcile()
  }

  // An inherited WSL CLI path or upstream Orca CLI handoff belongs to another launch.
  delete baseEnv.ORCA_WSL_CLI_DIR
  delete baseEnv.ORCA_CLI_COMMAND
  delete baseEnv.ORCA_CLI_HANDOFF
  delete baseEnv[PERSONAL_BRAND.cliCommandEnvVar]
  delete baseEnv.SUNSHINE_CLI_HANDOFF
  // WSL wrapper state and development CLI routing require the owning instance's userData root.
  if (opts.isWsl) {
    wslInteropHealthMonitor.noteActivity(opts.wslDistro ?? null)
    baseEnv.ORCA_USER_DATA_PATH = opts.userDataPath
    const managedCliDir = getManagedWslCliDir(opts)
    if (managedCliDir) {
      baseEnv.ORCA_WSL_CLI_DIR = managedCliDir
    }
  } else if (!opts.isPackaged) {
    baseEnv.ORCA_USER_DATA_PATH ??= opts.userDataPath
  }
  const cliLauncher = prependOrcaCliDirToChildPath(baseEnv, {
    isPackaged: opts.isPackaged,
    userDataPath: opts.userDataPath,
    resourcesPath: opts.resourcesPath
  })
  if (opts.isWsl) {
    // Advertise the managed WSL CLI name for agent guidance.
    baseEnv[PERSONAL_BRAND.cliCommandEnvVar] = getWslCliCommandName(opts.isPackaged)
  }
  recordWindowsPtyCliPathPrefix(baseEnv, opts.isWsl ? null : cliLauncher)
  appendAgentFallbackDirsToChildPath(baseEnv, process.platform, {
    includeCodexAppFallback: !opts.isWsl
  })

  if (
    opts.routeBrowserOpensToClient === true &&
    baseEnv.BROWSER === undefined &&
    process.env.BROWSER === undefined
  ) {
    baseEnv.BROWSER = opts.isWsl
      ? getWslCliCommandName(opts.isPackaged)
      : resolveTerminalBrowserCommand(cliLauncher)
  }
  // Browser-relayed, headless, and paired desktop hosts can all have viewers on another machine (#74772).
  applyRemoteViewerClipboardEnv(baseEnv, {
    launchAgent: opts.launchAgent,
    viewerIsRemote: opts.routeBrowserOpensToClient === true,
    hasPairedRemoteClients: opts.hasPairedRemoteClients,
    hostAllowsOsc52Clipboard: opts.hostAllowsOsc52Clipboard,
    shellPath: opts.shellPath
  })

  // Scrub after prepends: sparse daemon env may make them reread unsanitized ambient PATH.
  stripLegacyTerminalShimEnv(baseEnv, process.platform)
  return baseEnv
}
