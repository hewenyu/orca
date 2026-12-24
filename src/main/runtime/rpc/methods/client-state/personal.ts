import { isPersonCaller } from '../orchestration/access/worker-approval-access'
import { omitChatNamingForNonDesktopCaller } from '../../../client/settings/runtime-client-settings-shape'
import {
  AgentStatusPane,
  PersonalProject,
  PersonalRoster,
  PersonalMode,
  PersonalConfig,
  PersonalSlots,
  PersonalRun,
  PersonalDispatch
} from '../../../../../shared/rpc-contract/client-ui/personal-params'
import { personalOrchestrationService as service } from '../../../../personal/personal-orchestration-service'
import {
  normalizeRepoPath,
  canonicalizeRepoPath
} from '../../../../personal/personal-orchestration-storage'
import {
  defineMethod,
  defineStreamingMethod,
  InvalidArgumentError,
  notShared,
  type RpcContext
} from '../../core'

export function isLocalDesktop(ctx: RpcContext): boolean {
  return (
    ctx.caller?.kind === 'desktop' &&
    ctx.callerScope?.kind === 'owner' &&
    !ctx.plugin &&
    !ctx.orchestrationCaller &&
    !ctx.pairedDeviceId
  )
}

export function assertLocalSettingsAccess(
  params: { floatingTerminalEnabled?: boolean; personalAgentSlots?: unknown },
  ctx: RpcContext
) {
  if (
    params.floatingTerminalEnabled !== undefined &&
    !(ctx.localDesktopConnection && isLocalDesktop(ctx))
  ) {
    throw new InvalidArgumentError('Floating workspace changes require a local desktop.')
  }
  if (params.personalAgentSlots !== undefined && !isLocalDesktop(ctx)) {
    throw new InvalidArgumentError('Personal agent slots require a local desktop.')
  }
}

export function desktop(ctx: RpcContext) {
  if (!isLocalDesktop(ctx)) {
    throw new InvalidArgumentError('Local desktop required')
  }
  return ctx.runtime
}

function registered(ctx: RpcContext, path: string) {
  const paths = desktop(ctx).personalProjectPaths()
  const canonical = normalizeRepoPath(path)
  if (!paths.some((candidate) => canonicalizeRepoPath(candidate) === canonical)) {
    throw new InvalidArgumentError('Unregistered project')
  }
  return canonical
}

const access = notShared('workspace')
const write = notShared('settings-write')

export async function listen(ctx: RpcContext, subscribe: () => () => void) {
  const signal = ctx.signal
  if (!signal || signal.aborted) {
    return
  }
  const stop = subscribe()
  try {
    if (!signal.aborted) {
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true })
      )
    }
  } finally {
    stop()
  }
}

export const PERSONAL_METHODS = [
  defineMethod({
    name: 'agentStatus.getSnapshot',
    ...access,
    params: null,
    handler: (_, c) => desktop(c).getAgentStatusSnapshotFn?.() ?? []
  }),
  defineMethod({
    name: 'agentStatus.getAuthority',
    ...access,
    params: AgentStatusPane,
    handler: ({ paneKey }, c) => desktop(c).readPaneAgentIdentity(paneKey) ?? null
  }),
  defineStreamingMethod({
    name: 'agentStatus.subscribe',
    ...access,
    params: null,
    handler: async (_, c, emit) => {
      const runtime = desktop(c)
      const update = () => emit({ rows: runtime.getAgentStatusSnapshotFn?.() ?? [] })
      update()
      await listen(c, () => runtime.subscribeAgentStatusRowChanges(update))
    }
  }),

  defineMethod({
    name: 'personal.getRepoSnapshot',
    ...access,
    params: PersonalProject,
    handler: (p, c) =>
      service.getRepoSnapshot(registered(c, p.repoPath), c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.getEffectiveRoster',
    ...access,
    params: PersonalRoster,
    handler: (p, c) =>
      service.getEffectiveRoster(
        p.repoPath ? registered(c, p.repoPath) : null,
        desktop(c).getPersonalAgentSlots()
      )
  }),
  defineMethod({
    name: 'personal.setMode',
    ...write,
    params: PersonalMode,
    handler: (p, c) =>
      service.setMode(registered(c, p.repoPath), p.mode, c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.initRepoConfig',
    ...write,
    params: PersonalProject,
    handler: (p, c) =>
      service.initRepoConfig(registered(c, p.repoPath), c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.saveRepoConfig',
    ...write,
    params: PersonalConfig,
    handler: (p, c) =>
      service.saveRepoConfig(registered(c, p.repoPath), p.draft, c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.saveRepoSlots',
    ...write,
    params: PersonalSlots,
    handler: (p, c) =>
      service.saveRepoSlots(registered(c, p.repoPath), p, c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.resetRepoConfig',
    ...write,
    params: PersonalProject,
    handler: (p, c) =>
      service.resetRepoConfig(registered(c, p.repoPath), c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.startDevRun',
    ...write,
    params: PersonalRun,
    handler: (p, c) =>
      service.startDevRun(registered(c, p.repoPath), p.runId, c.runtime.getPersonalAgentSlots())
  }),
  defineMethod({
    name: 'personal.recordBatonDispatched',
    ...write,
    params: PersonalDispatch,
    handler: (p, c) =>
      service.recordBatonDispatched(
        registered(c, p.repoPath),
        p.dispatchId,
        p.stepIndex,
        c.runtime.getPersonalAgentSlots()
      )
  }),
  defineMethod({
    name: 'personal.finishDevRun',
    ...write,
    params: PersonalProject,
    handler: (p, c) =>
      service.finishDevRun(registered(c, p.repoPath), c.runtime.getPersonalAgentSlots())
  }),
  defineStreamingMethod({
    name: 'personal.subscribeRepoState',
    ...access,
    params: PersonalProject,
    handler: async (p, c, emit) => {
      const repoPath = registered(c, p.repoPath)
      emit({
        repoPath,
        state: service.getRepoSnapshot(repoPath, c.runtime.getPersonalAgentSlots()).state
      })
      await listen(c, () =>
        service.onStateChanged((path, state) => {
          if (
            path === repoPath &&
            c.runtime
              .personalProjectPaths()
              .some((candidate) => canonicalizeRepoPath(candidate) === path)
          ) {
            emit({ repoPath, state })
          }
        })
      )
    }
  }),
  defineStreamingMethod({
    name: 'settings.subscribe',
    ...access,
    params: null,
    handler: async (_, c, emit) => {
      const runtime = desktop(c)
      const update = () =>
        emit({
          settings: projectSettingsForCaller(runtime.getClientSettings(), c)
        })
      update()
      await listen(c, () => runtime.onClientSettingsChanged(update))
    }
  })
]

export const isPairedDesktopPerson = (ctx: RpcContext): boolean =>
  ctx.callerScope?.kind === 'runtime-paired' &&
  !ctx.callerScope.browser &&
  ctx.caller?.kind === 'paired-device' &&
  isPersonCaller(ctx)

export const projectSettingsForCaller = <T extends { chatNaming?: unknown }>(
  settings: T,
  ctx: RpcContext
) =>
  isLocalDesktop(ctx)
    ? {
        ...settings,
        personalAgentSlots: ctx.runtime.getPersonalAgentSlots(),
        ...(ctx.localDesktopConnection
          ? {
              floatingTerminalEnabled: ctx.runtime.requireStore().getSettings()
                .floatingTerminalEnabled
            }
          : {})
      }
    : isPairedDesktopPerson(ctx)
      ? settings
      : omitChatNamingForNonDesktopCaller(settings)
