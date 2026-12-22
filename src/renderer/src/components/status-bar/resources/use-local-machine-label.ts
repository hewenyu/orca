import { useEffect, useState } from 'react'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { getHostSettingOverride } from '../../../../../shared/execution-host/host-setting-overrides'
import type { AppState } from '@/store/types'
import { useAppStoreKeyWhen } from '@/store/use-app-store-keys'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'

let cachedLocalHostname: string | null = null
let pendingLocalHostname: Promise<string> | null = null

function loadLocalHostname(): Promise<string> {
  if (cachedLocalHostname !== null) {
    return Promise.resolve(cachedLocalHostname)
  }
  if (!pendingLocalHostname) {
    const read = typeof window !== 'undefined' ? window.api?.app?.getLocalHostname : undefined
    pendingLocalHostname = read
      ? read()
          .then((name) => {
            cachedLocalHostname = name?.trim() ?? ''
            return cachedLocalHostname
          })
          .catch(() => {
            cachedLocalHostname = ''
            return ''
          })
      : Promise.resolve('')
  }
  return pendingLocalHostname
}

function useLocalHostname(enabled: boolean): string {
  const [hostname, setHostname] = useState(() => cachedLocalHostname ?? '')
  useEffect(() => {
    if (!enabled || cachedLocalHostname !== null) {
      return
    }
    let active = true
    void loadLocalHostname().then((resolved) => {
      if (active) {
        setHostname(resolved)
      }
    })
    return () => {
      active = false
    }
  }, [enabled])
  return cachedLocalHostname ?? hostname
}

function selectLocalMachineLabel(settings: AppState['settings'], localHostname?: string): string {
  const override = settings
    ? getHostSettingOverride(settings, LOCAL_EXECUTION_HOST_ID, 'displayLabel')
    : undefined
  const configured = settings?.machineName?.trim()
  const host = localHostname?.trim().replace(/\.local$/i, '')
  return override || configured || host || translateLocalExecutionHostLabel('Local')
}

export function useLocalMachineLabel(enabled: boolean): string {
  const needsHostname = useAppStoreKeyWhen(
    enabled,
    'settings',
    (settings) =>
      !settings?.machineName?.trim() &&
      !getHostSettingOverride(settings, LOCAL_EXECUTION_HOST_ID, 'displayLabel'),
    false
  )
  const localHostname = useLocalHostname(needsHostname)
  return useAppStoreKeyWhen(
    enabled,
    'settings',
    (settings) => selectLocalMachineLabel(settings, localHostname),
    ''
  )
}
