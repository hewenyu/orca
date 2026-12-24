import { useMountedRef } from '@/hooks/useMountedRef'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { HardDrive, Network, RefreshCw, ShieldCheck } from 'lucide-react'
import { useStatusAnnouncement } from '@/hooks/use-status-announcement'
import { toast } from 'sonner'
import type {
  DeveloperPermissionId,
  DeveloperPermissionState
} from '../../../../../shared/app-lifecycle/permissions/developer-permissions-types'
import { Button } from '../../ui/button'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { DeveloperPermissionActions } from './DeveloperPermissionActions'
import { LocalNetworkConnectionTest } from './LocalNetworkConnectionTest'
import {
  developerPermissionStatusClass,
  developerPermissionStatusLabel
} from './developer-permission-status'
import { showDeveloperPermissionRequestNotice } from './developer-permission-request-notice'
import { TerminalTccAttributionNotice } from './TerminalTccAttributionNotice'
import { SETTINGS_GROUP_ROW_BLEED_CLASS, SettingsGroup } from '../section-layout/SettingsGroup'
import { cn } from '@/lib/class-names'
import {
  DEVELOPER_PERMISSIONS_OVERVIEW_ID,
  getDeveloperPermissionSettingId
} from './developer-permissions-search'

type PermissionDefinition = {
  id: DeveloperPermissionId
  label: string
  description: string
  actionLabel: string
  icon: ReactNode
}

const openSettingsActionLabel = (): string =>
  translate('auto.components.settings.DeveloperPermissionsPane.b8cd05701d', 'Open settings')

const PERMISSIONS: PermissionDefinition[] = [
  {
    id: 'full-disk-access',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.c566bca278',
        'Full Disk Access'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.7ca17b62c8',
        'macOS attributes agent and terminal access to Sunshine. Grant access and restart Sunshine to reduce prompts when reading other apps’ data.'
      )
    },
    get actionLabel() {
      return openSettingsActionLabel()
    },
    icon: <HardDrive className="size-4" />
  },
  {
    id: 'local-network',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.78b1e0b9d4',
        'Local network'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.f903bf20b5',
        'Allow LAN mobile remote pairing and local dev servers on your local network. macOS doesn’t report this permission’s status.'
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.e2596159f6',
        'Request access'
      )
    },
    icon: <Network className="size-4" />
  }
]

export function DeveloperPermissionsPane(): React.JSX.Element {
  const t = useTranslate()
  const [states, setStates] = useState<DeveloperPermissionState[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingId, setPendingId] = useState<DeveloperPermissionId | null>(null)
  const mountedRef = useMountedRef()
  const refreshSequenceRef = useRef(0)

  const { announce, statusRegion } = useStatusAnnouncement()

  const stateById = useMemo(
    () => new Map(states.map((state) => [state.id, state] as const)),
    [states]
  )

  const refresh = useCallback(async () => {
    const refreshId = ++refreshSequenceRef.current
    setLoading(true)
    try {
      const nextStates = await window.api.developerPermissions.getStatus()
      if (mountedRef.current && refreshId === refreshSequenceRef.current) {
        setStates(nextStates)
        return nextStates
      }
    } catch {
      if (mountedRef.current && refreshId === refreshSequenceRef.current) {
        toast.error(
          translate(
            'auto.components.settings.DeveloperPermissionsPane.a552887288',
            'Could not load developer permissions'
          )
        )
      }
    } finally {
      if (mountedRef.current && refreshId === refreshSequenceRef.current) {
        setLoading(false)
      }
    }
    return []
  }, [mountedRef])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Refresh after returning from System Settings so permission chips update without idle systemPreferences polling.
  useEffect(() => {
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const request = async (id: DeveloperPermissionId): Promise<void> => {
    setPendingId(id)
    try {
      const result = await window.api.developerPermissions.request({ id })
      if (!mountedRef.current) {
        return
      }
      const refreshed = await refresh()
      if (!mountedRef.current) {
        return
      }
      const granted = refreshed.some((entry) => entry.id === id && entry.status === 'granted')
      showDeveloperPermissionRequestNotice(
        result,
        () => {
          void window.api.developerPermissions.openSettings({ id: 'local-network' })
        },
        granted ? announce : undefined
      )
    } catch {
      if (mountedRef.current) {
        toast.error(
          t(
            'auto.components.settings.DeveloperPermissionsPane.bfa3402305',
            'Could not request permission'
          )
        )
      }
    } finally {
      if (mountedRef.current) {
        setPendingId(null)
      }
    }
  }

  return (
    <div className="space-y-10">
      <TerminalTccAttributionNotice />
      {statusRegion}
      <SettingsGroup
        id={DEVELOPER_PERMISSIONS_OVERVIEW_ID}
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4" />
            {t(
              'auto.components.settings.DeveloperPermissionsPane.6f011b9bf6',
              "Terminal tools inherit Sunshine's macOS privacy envelope."
            )}
          </span>
        }
        description={t(
          'auto.components.settings.DeveloperPermissionsPane.6326a4c5cc',
          'Grant macOS privacy permissions as needed for protected folders, LAN mobile remote pairing, and local dev servers.'
        )}
        action={
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void refresh()}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('auto.components.settings.DeveloperPermissionsPane.4c17304beb', 'Refresh')}
          </Button>
        }
      >
        {PERMISSIONS.map((permission) => {
          const state = stateById.get(permission.id)
          const status = state?.status
          const pending = pendingId === permission.id
          const settingId = getDeveloperPermissionSettingId(permission.id)

          return (
            <div key={permission.id} data-settings-row="">
              <div
                data-settings-section={settingId}
                className={cn(
                  SETTINGS_GROUP_ROW_BLEED_CLASS,
                  'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3'
                )}
              >
                <div className="flex min-w-0 grow basis-56 items-start gap-3">
                  <div className="mt-0.5 text-muted-foreground">{permission.icon}</div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{permission.label}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${developerPermissionStatusClass(
                          status
                        )}`}
                      >
                        {permission.id === 'full-disk-access' &&
                          t('auto.components.settings.DeveloperPermissionsPane.appStatus', 'App: ')}
                        {developerPermissionStatusLabel(permission.id, status, t)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{permission.description}</p>
                    {permission.id === 'full-disk-access' && state?.terminalHostStatus && (
                      <p className="text-xs text-muted-foreground">
                        {t(
                          'auto.components.settings.DeveloperPermissionsPane.terminalHostStatus',
                          'Terminal hosts: '
                        )}
                        {developerPermissionStatusLabel(permission.id, state.terminalHostStatus, t)}
                        {state.terminalHostStatus !== 'granted' && (
                          <>
                            {' '}
                            {t(
                              'auto.components.settings.DeveloperPermissionsPane.terminalHostRecovery',
                              'Save work and close affected terminals in Terminal → Manage Sessions. If new terminals still fail, restart the daemon. This closes its terminals.'
                            )}
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <DeveloperPermissionActions
                  id={permission.id}
                  actionLabel={permission.actionLabel}
                  pending={pending}
                  status={status}
                  onRequest={(id) => void request(id)}
                />
              </div>
              {permission.id === 'local-network' && <LocalNetworkConnectionTest />}
            </div>
          )
        })}
      </SettingsGroup>
    </div>
  )
}
