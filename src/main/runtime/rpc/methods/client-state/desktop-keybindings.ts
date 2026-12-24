import { homedir } from 'node:os'
import { isKeybindingActionId } from '../../../../../shared/keybindings/definitions'
import { getUnavailableKeybindingActionIds } from '../../../../../shared/keybindings/keybinding-feature-gates'
import type { KeybindingFileSnapshot } from '../../../../../shared/keybindings/types'
import { LocalKeybinding } from '../../../../../shared/rpc-contract/client-ui/local-host-params'
import { areFloatingWorkspaceShortcutsActive } from '../../../../../shared/settings/floating-workspace-cohort'
import { KeybindingService } from '../../../../keybindings/keybinding-service'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import {
  defineMethod,
  defineStreamingMethod,
  InvalidArgumentError,
  notShared,
  type RpcContext
} from '../../core'
import { desktop, listen } from './personal'

function createBindings(runtime: OrcaRuntimeService) {
  const store = runtime.requireStore()
  const settings = store.getSettings()
  const service = new KeybindingService({
    homePath: homedir(),
    getLegacyOverrides: () => settings.keybindings,
    legacyTabSwitchDefaults: settings.tabSwitchKeybindingSeed === 'legacy',
    legacySearchDefaults:
      (process.platform === 'darwin'
        ? settings.searchKeybindingSeed
        : settings.nonMacSearchKeybindingSeed) === 'legacy',
    getFloatingWorkspaceShortcutsActive: () =>
      areFloatingWorkspaceShortcutsActive(store.getSettings()),
    getUnavailableActionIds: () => getUnavailableKeybindingActionIds(store.getSettings())
  })
  const listeners = new Set<(value: KeybindingFileSnapshot) => void>()
  function publish(value: KeybindingFileSnapshot) {
    for (const listener of listeners) {
      listener(value)
    }
    return value
  }
  function current() {
    const snapshot = service.getSnapshot()
    if (
      service.committedFloatingWorkspaceShortcutsActive() !==
      areFloatingWorkspaceShortcutsActive(store.getSettings())
    ) {
      try {
        return publish(service.reload())
      } catch {
        return publish(service.publishInactiveFloatingWorkspaceFallback())
      }
    }
    return snapshot
  }
  return {
    service,
    current,
    publish,
    subscribe(listener: (value: KeybindingFileSnapshot) => void) {
      listener(current())
      listeners.add(listener)
      const stop = runtime.onClientSettingsChanged(current)
      return () => {
        stop()
        listeners.delete(listener)
      }
    }
  }
}

const services = new WeakMap<OrcaRuntimeService, ReturnType<typeof createBindings>>()

function keys(ctx: RpcContext) {
  const runtime = desktop(ctx)
  let bindings = services.get(runtime)
  if (!bindings) {
    bindings = createBindings(runtime)
    services.set(runtime, bindings)
  }
  return bindings
}

export function ensureKeys(ctx: RpcContext) {
  const { publish, service } = keys(ctx)
  return publish(service.ensureFile())
}

export const DESKTOP_KEYBINDING_METHODS = [
  defineMethod({
    name: 'keybindings.get',
    ...notShared('workspace'),
    params: null,
    handler: (_, ctx) => keys(ctx).current()
  }),
  defineStreamingMethod({
    name: 'keybindings.subscribe',
    ...notShared('workspace'),
    params: null,
    handler: async (_, ctx, emit) => {
      const bindings = keys(ctx)
      await listen(ctx, () => bindings.subscribe(emit))
    }
  }),
  defineMethod({
    name: 'keybindings.reload',
    ...notShared('workspace'),
    params: null,
    handler: (_, ctx) => {
      const { publish, service } = keys(ctx)
      return publish(service.reload())
    }
  }),
  defineMethod({
    name: 'keybindings.ensureFile',
    ...notShared('settings-write'),
    params: null,
    handler: (_, ctx) => ensureKeys(ctx)
  }),
  defineMethod({
    name: 'keybindings.setAction',
    ...notShared('settings-write'),
    params: LocalKeybinding,
    handler: ({ actionId, bindings }, ctx) => {
      const { publish, service } = keys(ctx)
      if (!isKeybindingActionId(actionId)) {
        throw new InvalidArgumentError('Unknown shortcut action')
      }
      return publish(service.setActionBindings(actionId, bindings))
    }
  })
]
