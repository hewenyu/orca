import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import type { DeveloperPermissionId } from '../../../shared/app-lifecycle/permissions/developer-permissions-types'

const openExternalMock = vi.hoisted(() => vi.fn(async () => {}))

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  shell: { openExternal: openExternalMock }
}))

import { registerDeveloperPermissionHandlers } from './developer-permissions'

describe('developerPermissions:openSettings allowlist', () => {
  afterEach(() => {
    openExternalMock.mockClear()
  })

  function setupOpenSettingsHandler() {
    const handlers = new Map<string, (event: IpcMainInvokeEvent, args: unknown) => unknown>()
    registerDeveloperPermissionHandlers({
      handle: (channel, listener) => {
        handlers.set(channel, listener as (event: IpcMainInvokeEvent, args: unknown) => unknown)
      }
    })
    const handler = handlers.get('developerPermissions:openSettings')
    if (!handler) {
      throw new Error('developerPermissions:openSettings handler not registered')
    }
    return (args: unknown) => handler({} as IpcMainInvokeEvent, args)
  }

  it('opens System Settings only for allowlisted permission IDs', async () => {
    const openSettings = setupOpenSettingsHandler()

    await openSettings({ id: 'full-disk-access' satisfies DeveloperPermissionId })
    await openSettings({ id: 'files-and-folders' satisfies DeveloperPermissionId })
    await openSettings({ id: 'local-network' satisfies DeveloperPermissionId })

    expect(openExternalMock).toHaveBeenCalledTimes(3)
    expect(openExternalMock).toHaveBeenNthCalledWith(
      1,
      'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'
    )
    expect(openExternalMock).toHaveBeenNthCalledWith(
      2,
      'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders'
    )
    expect(openExternalMock).toHaveBeenNthCalledWith(
      3,
      'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_LocalNetwork'
    )
  })

  it('ignores stripped and unknown permission IDs without opening System Settings', async () => {
    const openSettings = setupOpenSettingsHandler()

    for (const id of [
      'microphone',
      'camera',
      'screen',
      'accessibility',
      'automation',
      'usb',
      'bluetooth',
      'unknown',
      'toString'
    ]) {
      await openSettings({ id })
    }

    expect(openExternalMock).not.toHaveBeenCalled()
  })
})
