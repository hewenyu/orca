import { access, constants, stat } from 'node:fs/promises'
import { isAbsolute, join, delimiter } from 'node:path'
import { resolvePtyShellPath } from '../../../../daemon/shell-readiness/shell-ready'
import { InvalidArgumentError, type RpcContext } from '../../core'
import { sharedCodexServersEnabled } from '../../../../codex/app-server/shared-servers/codex-shared-server-rollout'
import { desktopSourceControl } from '../../../client/settings/desktop-source-control'
import { isPersonCaller } from '../orchestration/access/worker-approval-access'
import { omitChatNamingForNonDesktopCaller } from '../../../client/settings/runtime-client-settings-shape'

export function isLocalDesktop(ctx: RpcContext): boolean {
  return (
    ctx.caller?.kind === 'desktop' &&
    ctx.callerScope?.kind === 'owner' &&
    !ctx.plugin &&
    !ctx.orchestrationCaller &&
    !ctx.pairedDeviceId
  )
}

async function validateShell(path: string) {
  if (!path) {
    return
  }
  const candidates = isAbsolute(path)
    ? [path]
    : path.includes('/')
      ? []
      : (process.env.PATH ?? '')
          .split(delimiter)
          .filter(isAbsolute)
          .map((dir) => join(dir, path))
  for (const file of candidates) {
    try {
      if ((await stat(file)).isFile()) {
        await access(file, constants.X_OK)
        return
      }
    } catch {
      continue
    }
  }
  throw new InvalidArgumentError('Choose an executable shell on this computer.')
}

export async function assertLocalSettingsAccess(
  params: {
    desktopShell?: { path: string }
    nativeChatInlineVisuals?: boolean
    nativeChatPromptSuggestions?: boolean
    desktopExperiments?: unknown
    desktopSourceControl?: unknown
    chatNaming?: unknown
    floatingTerminalEnabled?: boolean
    personalAgentSlots?: unknown
  },
  ctx: RpcContext
) {
  const local = isLocalDesktop(ctx)
  const native = ctx.localDesktopConnection && local
  if (params.nativeChatPromptSuggestions !== undefined && !native) {
    throw new InvalidArgumentError('Prompt suggestions require a local desktop.')
  }
  if (params.nativeChatInlineVisuals !== undefined && !native) {
    throw new InvalidArgumentError('Inline visuals require a local desktop.')
  }
  if (params.desktopShell) {
    if (!native || process.platform === 'win32') {
      throw new InvalidArgumentError('Changing the shell requires a local Unix desktop.')
    }
    await validateShell(params.desktopShell.path)
  }
  if (params.desktopExperiments !== undefined && !native) {
    throw new InvalidArgumentError('Experimental settings require a local desktop.')
  }
  if (params.floatingTerminalEnabled !== undefined && !native) {
    throw new InvalidArgumentError('Floating workspace changes require a local desktop.')
  }
  if (params.desktopSourceControl !== undefined && (!native || params.chatNaming !== undefined)) {
    throw new InvalidArgumentError(
      'Change source control settings separately from the local desktop.'
    )
  }
  if (params.personalAgentSlots !== undefined && !local) {
    throw new InvalidArgumentError('Personal agent slots require a local desktop.')
  }
}

export const isPairedDesktopPerson = (ctx: RpcContext): boolean =>
  ctx.callerScope?.kind === 'runtime-paired' &&
  !ctx.callerScope.browser &&
  ctx.caller?.kind === 'paired-device' &&
  isPersonCaller(ctx)

function desktopExperiments(ctx: RpcContext) {
  const settings = ctx.runtime.requireStore().getSettings()
  const idle = settings.agentHibernationIdleMs
  return {
    sharedCodex: sharedCodexServersEnabled(settings),
    agentHibernation: settings.experimentalAgentHibernation === true,
    idleMinutes:
      typeof idle === 'number' && idle >= 60000 && idle <= 86400000 ? Math.round(idle / 60000) : 30
  }
}

function deviceSettings(ctx: RpcContext) {
  const settings = ctx.runtime.requireStore().getSettings()
  return {
    desktopExperiments: desktopExperiments(ctx),
    desktopSourceControl: desktopSourceControl(settings),
    nativeChatInlineVisuals: settings.nativeChatInlineVisuals !== false,
    nativeChatPromptSuggestions: settings.nativeChatPromptSuggestions !== false,
    nativeChatResumeWorkOnRestart: settings.nativeChatResumeWorkOnRestart !== false,
    floatingTerminalEnabled: settings.floatingTerminalEnabled,
    ...(process.platform === 'win32'
      ? {}
      : {
          desktopShell: {
            system: resolvePtyShellPath({}),
            path: settings.terminalDefaultShell ?? '',
            args: settings.terminalDefaultShellArgs ?? null
          }
        })
  }
}

export const projectSettingsForCaller = <T extends { chatNaming?: unknown }>(
  settings: T,
  ctx: RpcContext
) =>
  isLocalDesktop(ctx)
    ? {
        ...settings,
        personalAgentSlots: ctx.runtime.getPersonalAgentSlots(),
        ...(ctx.localDesktopConnection ? deviceSettings(ctx) : {})
      }
    : isPairedDesktopPerson(ctx)
      ? settings
      : omitChatNamingForNonDesktopCaller(settings)
