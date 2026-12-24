import { ipcMain } from 'electron'
import { LEGACY_RELAY_BRIDGE_CHANNELS } from '../../../shared/remote-runtime/relay/legacy-relay-bridge-contract'
import {
  botsDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  remotePairingDisabledMessage
} from '../../../shared/personal/phase1-surface-policy'

function disabledSurfaceError(message: string): Error {
  return Object.assign(new Error(message), { code: PHASE1_STRIPPED_SURFACE_CODE })
}

function registerStub(channel: string, handler: () => unknown): void {
  ipcMain.removeHandler?.(channel)
  ipcMain.handle(channel, handler)
}

const SHARED_BOT_HOST_MUTATING_CHANNELS = [
  'sharedBotHosts:sendAgain',
  'sharedBotHosts:accept',
  'sharedBotHosts:decline'
] as const

const SSH_EMPTY_ARRAY_CHANNELS = [
  'ssh:listTargets',
  'ssh:listPortForwards',
  'ssh:listUnrestoredPortForwards',
  'ssh:listDetectedPorts'
] as const

const SSH_NULL_CHANNELS = ['ssh:resolveConfigHost', 'ssh:getState'] as const

const SSH_MUTATING_CHANNELS = [
  'ssh:addTarget',
  'ssh:updateTarget',
  'ssh:removeTarget',
  'ssh:checkRemoveTarget',
  'ssh:connect',
  'ssh:disconnect',
  'ssh:testConnection',
  'ssh:addPortForward',
  'ssh:ensurePortForward',
  'ssh:updatePortForward',
  'ssh:removePortForward',
  'ssh:removeSavedPortForward',
  'ssh:browseDir',
  'ssh:submitCredential'
] as const

const LEGACY_RELAY_BRIDGE_MUTATING_CHANNELS = [
  LEGACY_RELAY_BRIDGE_CHANNELS.attach,
  LEGACY_RELAY_BRIDGE_CHANNELS.close
] as const

export function registerPhase1DisabledIpcStubs(): void {
  if (!PERSONAL_PHASE1_SURFACES.bots) {
    registerStub('sharedBotHosts:list', () => ({ hosts: [], sharing: false, requests: [] }))
    for (const channel of SHARED_BOT_HOST_MUTATING_CHANNELS) {
      registerStub(channel, () => {
        throw disabledSurfaceError(botsDisabledMessage())
      })
    }
  }

  if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
    for (const channel of SSH_EMPTY_ARRAY_CHANNELS) {
      registerStub(channel, () => [])
    }
    registerStub('ssh:listRemovedTargetLabels', () => ({}))
    registerStub('ssh:importConfig', () => ({ targets: [], repoReadoptions: [] }))
    registerStub('ssh:listConfigHosts', () => ({
      hosts: [],
      totalHostCount: 0,
      newHostCount: 0,
      matchCount: 0,
      hasMore: false
    }))
    for (const channel of SSH_NULL_CHANNELS) {
      registerStub(channel, () => null)
    }
    registerStub('ssh:needsPassphrasePrompt', () => false)
    for (const channel of SSH_MUTATING_CHANNELS) {
      registerStub(channel, () => {
        throw disabledSurfaceError(remotePairingDisabledMessage())
      })
    }

    registerStub(LEGACY_RELAY_BRIDGE_CHANNELS.listPanes, () => [])
    for (const channel of LEGACY_RELAY_BRIDGE_MUTATING_CHANNELS) {
      registerStub(channel, () => {
        throw disabledSurfaceError(remotePairingDisabledMessage())
      })
    }
  }
}
