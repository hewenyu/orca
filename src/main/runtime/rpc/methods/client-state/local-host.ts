import { runProcess } from '@orca/process-host'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { getAppEnvironment } from '../../../../../shared/app-lifecycle/app-environment'
import { runKeyedSerializedOperation } from '../../../../../shared/concurrency/keyed-serialized-operations'
import { isKeybindingActionId } from '../../../../../shared/keybindings/definitions'
import {
  LocalKeybinding,
  LocalPermission,
  LocalNetworkTest,
  LocalPath,
  LocalEditor,
  LocalWorktreeLabel
} from '../../../../../shared/rpc-contract/client-ui/local-host-params'
import { CliInstaller } from '../../../../cli/cli-installer'
import {
  launchExternalEditor,
  resolveExternalEditorLaunchSpec
} from '../../../../external-editors/external-editor-launch'
import { resolveOpenInEditorCommand } from '../../../../external-editors/open-in-editor-command'
import {
  DEVELOPER_PERMISSION_IDS,
  getPermissionState,
  openPrivacyPane,
  requestPermission
} from '../../../../ipc/developer-permissions/developer-permission-service'
import { testLocalNetworkConnection } from '../../../../ipc/developer-permissions/local-network-connection-test'
import { registerLocalhostLabel } from '../../../../ipc/ports/register-localhost-label'
import { resolveOwnedPathTarget } from '../../../../ipc/shell/shell-owned-path-target'
import { KeybindingService } from '../../../../keybindings/keybinding-service'
import { savedWorkspaceRoutingCatalog } from '../../../../persistence/profile-save-domains'
import {
  defineMethod,
  defineStreamingMethod,
  InvalidArgumentError,
  notShared,
  type RpcContext
} from '../../core'
import { getPairingNetworkInterfaces } from '../../server/pairing/network/pairing-network-interfaces'
import { desktop, listen } from './personal'

const read = notShared('workspace')
const write = notShared('settings-write')
const pairing = notShared('pairing-admin')
let service: KeybindingService | undefined
function keys(ctx: RpcContext) {
  desktop(ctx)
  service ??= new KeybindingService({ homePath: homedir() })
  return service
}

const registrations = new Map<string, Promise<void>>()
function cli(ctx: RpcContext, operation: 'install' | 'remove' | 'getStatus') {
  desktop(ctx)
  const app = getAppEnvironment()
  const launcher = app.getCliLauncherPath?.()
  if (!launcher) {
    throw new Error('Headless CLI launcher unavailable')
  }
  return runKeyedSerializedOperation(registrations, 'local', () =>
    new CliInstaller({
      resourcesPath: app.getAppPath(),
      hostLauncherPath: launcher
    })[operation]()
  )
}

async function reveal(path: string) {
  async function run(program: string, args: string[]) {
    const result = await runProcess({ program, args, timeoutMs: 10000 })
    if (result.code !== 0) {
      throw new Error('Could not open file manager')
    }
  }
  if (process.platform === 'darwin') {
    await run('/usr/bin/open', ['-R', path])
  } else if (process.platform === 'win32') {
    await run('explorer.exe', ['/select,', path])
  } else {
    await run('xdg-open', [dirname(path)])
  }
}

export const LOCAL_HOST_METHODS = [
  defineMethod({
    name: 'keybindings.get',
    ...read,
    params: null,
    handler: (_, ctx) => keys(ctx).getSnapshot()
  }),
  defineMethod({
    name: 'keybindings.reload',
    ...read,
    params: null,
    handler: (_, ctx) => keys(ctx).reload()
  }),
  defineMethod({
    name: 'keybindings.ensureFile',
    ...write,
    params: null,
    handler: (_, ctx) => keys(ctx).ensureFile()
  }),
  defineMethod({
    name: 'keybindings.setAction',
    ...write,
    params: LocalKeybinding,
    handler: ({ actionId, bindings }, ctx) => {
      if (!isKeybindingActionId(actionId)) {
        throw new InvalidArgumentError('Unknown shortcut action')
      }
      return keys(ctx).setActionBindings(actionId, bindings)
    }
  }),
  defineMethod({
    name: 'keybindings.openFile',
    ...write,
    params: null,
    handler: async (_, ctx) => {
      const snapshot = keys(ctx).ensureFile()
      await launchExternalEditor(
        resolveExternalEditorLaunchSpec(resolveOpenInEditorCommand({}, undefined)!, snapshot.path)
      )
      return snapshot
    }
  }),
  defineMethod({
    name: 'keybindings.revealFile',
    ...write,
    params: null,
    handler: async (_, ctx) => {
      const snapshot = keys(ctx).ensureFile()
      await reveal(snapshot.path)
      return snapshot
    }
  }),
  defineMethod({
    name: 'cli.getInstallStatus',
    ...read,
    params: null,
    handler: (_, ctx) => cli(ctx, 'getStatus')
  }),
  defineMethod({
    name: 'cli.install',
    ...write,
    params: null,
    handler: (_, ctx) => cli(ctx, 'install')
  }),
  defineMethod({
    name: 'cli.remove',
    ...write,
    params: null,
    handler: (_, ctx) => cli(ctx, 'remove')
  }),
  defineMethod({
    name: 'developerPermissions.getStatus',
    ...read,
    params: null,
    handler: (_, ctx) => {
      desktop(ctx)
      return Promise.all(DEVELOPER_PERMISSION_IDS.map(getPermissionState))
    }
  }),
  defineMethod({
    name: 'developerPermissions.request',
    ...write,
    params: LocalPermission,
    handler: ({ id }, ctx) => {
      desktop(ctx)
      return requestPermission(id)
    }
  }),
  defineMethod({
    name: 'developerPermissions.openSettings',
    ...write,
    params: LocalPermission,
    handler: ({ id }, ctx) => {
      desktop(ctx)
      return openPrivacyPane(id)
    }
  }),
  defineMethod({
    name: 'developerPermissions.testLocalNetworkConnection',
    ...write,
    params: LocalNetworkTest,
    handler: (p, ctx) => {
      desktop(ctx)
      return testLocalNetworkConnection(p)
    }
  }),
  defineMethod({
    name: 'localhostWorktreeLabels.register',
    ...write,
    params: LocalWorktreeLabel,
    handler: (p, c) => registerLocalhostLabel(desktop(c).requireStore(), p)
  }),
  defineMethod({
    name: 'shell.openInFileManager',
    ...read,
    params: LocalPath,
    handler: async (p, c) => {
      const target = await resolveOwnedPathTarget(p.path, p.ownerHostId, desktop(c).requireStore())
      if (!target.ok) {
        return target
      }
      await reveal(target.path)
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'shell.openInExternalEditor',
    ...read,
    params: LocalEditor,
    handler: async (p, c) => {
      const store = desktop(c).requireStore()
      const target = await resolveOwnedPathTarget(p.path, p.ownerHostId, store)
      if (!target.ok) {
        return target
      }
      const command = resolveOpenInEditorCommand(p, store.getSettings().openInApplications)
      if (!command) {
        return { ok: false, reason: 'launch-failed' }
      }
      await launchExternalEditor(resolveExternalEditorLaunchSpec(command, target.path))
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'pairing.listNetworkInterfaces',
    ...pairing,
    params: null,
    handler: async (_, ctx) => {
      desktop(ctx)
      if (!ctx.pairingAdmin?.listenerHost) {
        throw new Error('Pairing unavailable')
      }
      return { interfaces: await getPairingNetworkInterfaces(ctx.pairingAdmin.listenerHost) }
    }
  }),
  defineStreamingMethod({
    name: 'pairing.subscribe',
    ...pairing,
    params: null,
    handler: async (_, ctx, emit) => {
      desktop(ctx)
      const admin = ctx.pairingAdmin
      const observe = admin?.observeDevices
      if (!admin || !observe) {
        throw new Error('Pairing unavailable')
      }
      const update = () => emit(admin.listDevices())
      update()
      await listen(ctx, () => observe(update))
    }
  }),
  defineMethod({
    name: 'session.get',
    ...read,
    params: null,
    handler: (_, ctx) => desktop(ctx).getWorkspaceSessionForHost('local')
  }),
  defineStreamingMethod({
    name: 'catalog.subscribe',
    ...read,
    params: null,
    handler: async (_, ctx, emit) => {
      const store = desktop(ctx).requireStore()
      const subscribe = store.onStateWritten?.bind(store)
      if (!subscribe) {
        throw new Error('Catalog unavailable')
      }
      const update = () => emit({ type: 'changed' })
      emit({ type: 'ready' })
      await listen(ctx, () =>
        subscribe((domains, options) => {
          if (savedWorkspaceRoutingCatalog(domains, options)) {
            update()
          }
        })
      )
    }
  })
]
