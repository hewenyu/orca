import { detectLocalTuiAgentCliPresence } from '../../../../agent-hooks/installation/local-agent-cli-presence'
import { PERSONAL_SUPPORTED_TUI_AGENTS } from '../../../../../shared/personal/phase1-surface-policy'
import { desktopFileOperation } from '../../../../filesystem/desktop-trash'
import { resolveFileExplorerPaths } from '../../../files/file-target'
import { resolveRuntimeAuthorizedPath } from '../../../files/chat-scratch-file-root'
import { realpath } from 'node:fs/promises'
import { isPathInsideOrEqual } from '../../../../../shared/file-access/cross-platform-path'
import { DESKTOP_KEYBINDING_METHODS, ensureKeys } from './desktop-keybindings'
import { DESKTOP_SESSION_METHODS } from './desktop-session'
import { runProcess } from '@orca/process-host'
import { dirname, relative, sep } from 'node:path'
import { getAppEnvironment } from '../../../../../shared/app-lifecycle/app-environment'
import { runKeyedSerializedOperation } from '../../../../../shared/concurrency/keyed-serialized-operations'
import {
  LocalTypography,
  LocalPermission,
  LocalFileOperation,
  LocalNetworkTest,
  LocalMobileAccess,
  LocalPath,
  LocalEditor,
  LocalWorktreeLabel
} from '../../../../../shared/rpc-contract/client-ui/local-host-params'
import { terminalTypography } from '../../../../terminal-config-import/typography'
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
import { defineMethod, defineStreamingMethod, notShared, type RpcContext } from '../../core'
import { getPairingNetworkInterfaces } from '../../server/pairing/network/pairing-network-interfaces'
import { desktop, listen } from './personal'

const read = notShared('workspace')
const write = notShared('settings-write')
const pairing = notShared('pairing-admin')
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
  ...DESKTOP_KEYBINDING_METHODS,
  defineMethod({
    name: 'keybindings.openFile',
    ...write,
    params: null,
    handler: async (_, ctx) => {
      const snapshot = ensureKeys(ctx)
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
      const snapshot = ensureKeys(ctx)
      await reveal(snapshot.path)
      return snapshot
    }
  }),
  defineMethod({
    name: 'shell.terminalTypography',
    ...read,
    params: LocalTypography,
    handler: ({ source }, ctx) => {
      desktop(ctx)
      return terminalTypography(source)
    }
  }),
  defineMethod({
    name: 'cli.localAgentPaths',
    ...read,
    params: null,
    handler: (_, ctx) => {
      const settings = desktop(ctx).requireStore().getSettings()
      return detectLocalTuiAgentCliPresence(PERSONAL_SUPPORTED_TUI_AGENTS, settings)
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
    name: 'shell.fileOperation',
    ...read,
    params: LocalFileOperation,
    handler: async (p, c) => {
      const runtime = desktop(c)
      const paths =
        p.action.kind === 'rename' ? [p.relativePath, p.action.destination] : [p.relativePath]
      const targets = await resolveFileExplorerPaths(runtime, p.worktree, paths)
      const authorized: string[] = []
      for (const target of targets) {
        if (target.executionHostId !== p.expectedExecutionHostId) {
          throw new Error('Expected a local worktree.')
        }
        const path = await resolveRuntimeAuthorizedPath(target.path, runtime.requireStore(), {
          preserveSymlink: true
        })
        const root = await realpath(target.worktree.path)
        if (
          root === path ||
          !isPathInsideOrEqual(root, path) ||
          relative(root, path)
            .split(sep)
            .some((part) => part.toLowerCase() === '.git')
        ) {
          throw new Error('Expected an item inside the selected worktree.')
        }
        authorized.push(path)
      }
      return desktopFileOperation(authorized[0], p.action, authorized[1])
    }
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
      const interfaces = await getPairingNetworkInterfaces(ctx.pairingAdmin.listenerHost)
      return { interfaces, mobileAddress: ctx.pairingAdmin.mobileAccess?.address }
    }
  }),
  defineMethod({
    name: 'pairing.setMobileAccess',
    ...pairing,
    params: LocalMobileAccess,
    handler: async ({ address }, ctx) => {
      desktop(ctx)
      const access = ctx.pairingAdmin?.mobileAccess
      if (!access) {
        throw new Error('Mobile access is controlled by the server.')
      }
      await access.set(address)
      return { mobileAddress: access.address }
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
  ...DESKTOP_SESSION_METHODS
]
