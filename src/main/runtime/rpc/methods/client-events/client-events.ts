import {
  getRegisteredSshState,
  listRegisteredSshTargets
} from '../../../../ssh/targets/ssh-target-registry'
import { getPublicSshState } from '../../../hosts/platform-probe/public-ssh-state'
import { defineMethod, defineStreamingMethod } from '../../core'
import {
  ClaimLegacyJournalRetirementParams,
  ClientEventsSubscribeParams,
  ClientEventsUnsubscribeParams
} from '../../../../../shared/rpc-contract/client-ui/client-events-params'
import { BROWSER_CLIENT_HOST_REQUEST_CAPABILITY } from '../../../../../shared/browser/client-hosting/browser-client-host-request-protocol'
import { getBrowserHostRequestRegistry } from '../../../browser-host/leases/browser-host-request-registry'
import {
  STRUCTURED_CHAT_START_TELEMETRY_CLIENT_CAPABILITY,
  STRUCTURED_CHAT_PROMPT_TELEMETRY_CLIENT_CAPABILITY
} from '../../../../../shared/agent-session/requests/structured-chat-dispatch-telemetry'
import { subscribeStructuredChatTelemetry } from '../../../../telemetry/structured-chat-dispatch'
import { structuredCallerFor } from '../structured-sessions/creation/structured-agent-session-gate'
import { callerTakesTabList } from '../../../session-tabs/person/person-workspace-target'
import { getLegacyJournalRetirementRelay } from '../../../../native-chat/agent-session-journal/journal-legacy-retirement-relay'
import {
  LEGACY_JOURNAL_DELETE_DIAGNOSTICS_CAPABILITY,
  LEGACY_JOURNAL_HOST_VERSION_CAPABILITY,
  LEGACY_JOURNAL_RETIREMENT_AVAILABLE,
  LEGACY_JOURNAL_RETIREMENT_CLIENT_CAPABILITY
} from '../../../../../shared/remote-runtime/protocol/legacy-journal-retirement-relay'
import type { RpcContext } from '../../core'

function legacyJournalRetirementDevice(ctx: RpcContext): string | undefined {
  return ctx.clientKind === 'runtime' &&
    ctx.callerScope?.kind !== 'bot-share' &&
    ctx.caller?.kind === 'paired-device' &&
    !ctx.caller.agent &&
    ctx.clientCapabilities?.includes(LEGACY_JOURNAL_RETIREMENT_CLIENT_CAPABILITY)
    ? ctx.caller.deviceId
    : undefined
}

let clientEventSubscriptionSeq = 0

export const CLIENT_EVENT_METHODS = [
  defineStreamingMethod({
    name: 'runtime.clientEvents.subscribe',
    permission: 'workspace',
    share: 'not-shared',
    params: ClientEventsSubscribeParams,
    handler: async (params, ctx, emit) => {
      const { runtime, connectionId, clientKind, pairedDeviceId, clientCapabilities } = ctx
      if (ctx.signal?.aborted) {
        return
      }
      const deliver = emit
      const tabLists = (list: string) =>
        callerTakesTabList(runtime.bots.list(), list, ctx.callerScope)
      await new Promise<void>((resolve) => {
        const unsubscribe = runtime.onClientEvent(
          (event) => {
            if (
              (event.type === 'agentOrchestrationChanged' ||
                event.type === 'activityMarksChanged' ||
                event.type === 'terminalAgentAttention') &&
              clientKind === 'mobile'
            ) {
              return
            }
            if (event.type === 'activityMarksChanged' && event.accountId) {
              return
            }
            deliver(event)
          },
          { consumesTerminalSideEffects: clientKind !== 'mobile', tabLists }
        )
        const unregisterHostVolunteer =
          params.browserHostRequests === true &&
          ctx.callerScope?.kind !== 'bot-share' &&
          clientKind === 'runtime' &&
          pairedDeviceId &&
          clientCapabilities?.includes(BROWSER_CLIENT_HOST_REQUEST_CAPABILITY)
            ? getBrowserHostRequestRegistry(runtime).register({ pairedDeviceId, emit })
            : undefined
        const readsStarts = clientCapabilities?.includes(
          STRUCTURED_CHAT_START_TELEMETRY_CLIENT_CAPABILITY
        )
        const readsPrompts =
          ctx.caller?.kind === 'paired-device' &&
          clientKind === 'runtime' &&
          clientCapabilities?.includes(STRUCTURED_CHAT_PROMPT_TELEMETRY_CLIENT_CAPABILITY)
        const unsubscribeTelemetry =
          readsStarts || readsPrompts
            ? subscribeStructuredChatTelemetry((event, callerKey) => {
                if (
                  callerKey === structuredCallerFor(ctx).callerKey &&
                  (event.type === 'structuredChatPromptAccepted' ? readsPrompts : readsStarts)
                ) {
                  emit(event)
                }
              })
            : undefined

        let unsubscribeRetirement: (() => void) | undefined
        const seq = ++clientEventSubscriptionSeq
        const subscriptionId = `runtime-client-events-${connectionId ?? 'inproc'}-${seq}`
        runtime.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            unsubscribe()
            unregisterHostVolunteer?.()
            unsubscribeTelemetry?.()
            unsubscribeRetirement?.()
            emit({ type: 'end' })
            resolve()
          },
          connectionId
        )

        for (const event of runtime.getTerminalSleepClientEventSnapshot?.() ?? []) {
          if (runtime.clientEventHeard(event, tabLists)) {
            deliver(event)
          }
        }
        for (const event of runtime.getNativeChatLaunchDraftResolutionClientEventSnapshot?.() ??
          []) {
          deliver(event)
        }
        const sshStates = listRegisteredSshTargets().flatMap((target) => {
          const state = getPublicSshState(getRegisteredSshState(target.id) ?? null)
          return state ? [{ targetId: target.id, state }] : []
        })
        const settings = runtime.getClientSettings()
        emit({
          type: 'ready',
          subscriptionId,
          snapshot: {
            sshStates,
            botQueueFollowUps: settings.botFollowUps === 'queue',
            nativeChatQueueFollowUps: settings.nativeChatQueueFollowUps,
            nativeChatCiResultLines: settings.nativeChatCiResultLines
          }
        })
        const retirementDevice = legacyJournalRetirementDevice(ctx)
        if (retirementDevice) {
          unsubscribeRetirement = getLegacyJournalRetirementRelay()?.subscribe(
            retirementDevice,
            () => emit({ type: LEGACY_JOURNAL_RETIREMENT_AVAILABLE })
          )
        }
      })
    }
  }),
  defineMethod({
    name: 'runtime.clientEvents.claimLegacyJournalRetirement',
    permission: 'workspace',
    share: 'not-shared',
    params: ClaimLegacyJournalRetirementParams,
    handler: async ({ consumer, notAccepting, result }, ctx) => {
      const device = legacyJournalRetirementDevice(ctx)
      const relay = getLegacyJournalRetirementRelay()
      if (!device || !relay) {
        return null
      }
      const owner = `${device}:${consumer}`
      if (result) {
        await relay.settle(owner, result, notAccepting ? device : undefined)
        return null
      }
      if (notAccepting) {
        relay.backOff(device, notAccepting)
        return null
      }
      const claim = relay.claim(device, owner)
      if (!claim) {
        return null
      }
      const supportsDiagnostics = ctx.clientCapabilities?.includes(
        LEGACY_JOURNAL_DELETE_DIAGNOSTICS_CAPABILITY
      )
      const supportsHostVersion = ctx.clientCapabilities?.includes(
        LEGACY_JOURNAL_HOST_VERSION_CAPABILITY
      )
      // Older desktops strictly validate the original claim and event shapes.
      const event = supportsDiagnostics
        ? claim.event
        : (({ delete_errno: _errno, delete_step: _step, ...rest }) => rest)(claim.event)
      return supportsHostVersion
        ? { receipt: claim.receipt, event, hostAppVersion: claim.hostAppVersion }
        : { receipt: claim.receipt, event }
    }
  }),
  defineMethod({
    name: 'runtime.clientEvents.unsubscribe',
    permission: 'workspace',
    share: 'not-shared',
    params: ClientEventsUnsubscribeParams,
    handler: async (params, { runtime, connectionId }) => {
      const expectedPrefix = `runtime-client-events-${connectionId ?? 'inproc'}-`
      if (!params.subscriptionId.startsWith(expectedPrefix)) {
        return { unsubscribed: false }
      }
      runtime.cleanupSubscription(params.subscriptionId)
      return { unsubscribed: true }
    }
  })
]
