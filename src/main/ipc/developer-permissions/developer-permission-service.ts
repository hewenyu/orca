import dgram from 'node:dgram'
import { runProcess } from '@orca/process-host'
import { getMacosFullDiskAccessStatus } from '../../macos-permissions/macos-full-disk-access-status'
import { getRunningTerminalHostsFullDiskAccessStatus } from '../../daemon/permissions/daemon-full-disk-access-status'
import type {
  DeveloperPermissionId,
  DeveloperPermissionRequestResult,
  DeveloperPermissionState,
  DeveloperPermissionStatus
} from '../../../shared/app-lifecycle/permissions/developer-permissions-types'

const PRIVACY_PANE_URLS: Partial<Record<DeveloperPermissionId, string>> = {
  'full-disk-access': 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  'files-and-folders':
    'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders',
  'local-network':
    'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_LocalNetwork'
}

export const DEVELOPER_PERMISSION_IDS: DeveloperPermissionId[] = [
  'full-disk-access',
  'local-network'
]

export const STRIPPED_PERMISSION_IDS: ReadonlySet<DeveloperPermissionId> = new Set([
  'microphone',
  'camera',
  'screen',
  'accessibility',
  'automation',
  'usb',
  'bluetooth'
])

export function unsupportedOffMac(): DeveloperPermissionStatus | null {
  return process.platform === 'darwin' ? null : 'unsupported'
}

export async function openPrivacyPane(
  id: DeveloperPermissionId,
  openExternal?: (url: string) => Promise<void>
): Promise<boolean> {
  if (STRIPPED_PERMISSION_IDS.has(id) || !Object.hasOwn(PRIVACY_PANE_URLS, id)) {
    return false
  }
  const url = PRIVACY_PANE_URLS[id]
  if (!url) {
    return false
  }
  if (openExternal) {
    await openExternal(url)
    return true
  }
  if (process.platform !== 'darwin') {
    return false
  }
  const result = await runProcess({ program: '/usr/bin/open', args: [url], timeoutMs: 10000 })
  if (result.code !== 0) {
    throw new Error('Could not open system preferences')
  }
  return true
}

function triggerLocalNetworkPrompt(): Promise<void> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    let settled = false
    let timeout: ReturnType<typeof setTimeout> | null = null
    function finish(): void {
      if (settled) {
        return
      }
      settled = true
      socket.removeListener('error', finish)
      if (timeout) {
        clearTimeout(timeout)
        timeout = null
      }
      try {
        socket.close()
      } catch {
        // Already closed or never fully bound.
      }
      resolve()
    }
    socket.on('error', finish)
    socket.bind(() => {
      const message = Buffer.from([0])
      socket.send(message, 0, message.length, 5353, '224.0.0.251', finish)
    })
    timeout = setTimeout(finish, 1000)
    if (typeof timeout.unref === 'function') {
      timeout.unref()
    }
  })
}

export async function getPermissionState(
  id: DeveloperPermissionId
): Promise<DeveloperPermissionState> {
  switch (id) {
    case 'full-disk-access': {
      const [status, terminalHostStatus] = await Promise.all([
        getMacosFullDiskAccessStatus(),
        process.platform === 'darwin'
          ? getRunningTerminalHostsFullDiskAccessStatus()
          : Promise.resolve(undefined)
      ])
      return {
        id,
        status,
        ...(terminalHostStatus !== undefined ? { terminalHostStatus } : {})
      }
    }
    // macOS exposes no per-app Files-and-Folders or Local Network status.
    case 'files-and-folders':
    case 'local-network':
      return { id, status: unsupportedOffMac() ?? 'unknown' }
    case 'microphone':
    case 'camera':
    case 'screen':
    case 'accessibility':
    case 'automation':
    case 'usb':
    case 'bluetooth':
      return { id, status: unsupportedOffMac() ?? 'denied' }
  }
}

export async function requestPermission(
  id: DeveloperPermissionId,
  openExternal?: (url: string) => Promise<void>
): Promise<DeveloperPermissionRequestResult> {
  if (process.platform !== 'darwin') {
    return { id, status: 'unsupported', openedSystemSettings: false }
  }

  if (STRIPPED_PERMISSION_IDS.has(id)) {
    return { id, status: 'denied', openedSystemSettings: false }
  }

  if (id === 'local-network') {
    await triggerLocalNetworkPrompt()
    return { id, status: 'unknown', openedSystemSettings: false }
  }

  const openedSystemSettings = await openPrivacyPane(id, openExternal)
  return { id, status: (await getPermissionState(id)).status, openedSystemSettings }
}
