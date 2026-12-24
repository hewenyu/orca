import { useState } from 'react'
import { AddRepoHostSelector } from './AddRepoHostSelector'
import type { useAddRepoHostSelection } from './use-add-repo-host-selection'
import {
  AddRemoteHostDialog,
  type AddRemoteHostMode
} from '../../host-admission/ssh/AddRemoteHostDialog'
import {
  openWslHostsSetting,
  useWslHostsAcceptNewWork,
  useWslHostsPaused
} from '../../../../runtime/hosts/wsl/use-wsl-hosts-enabled'
import { getWslHostsPausedShortLabel } from '../../host-admission/wsl/wsl-host-row-status'
import { useTranslate } from '../../../../i18n/use-translate'
import { syncSshConfigTargetsPassively } from '@/runtime/hosts/ssh/ssh-config-passive-sync'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../../shared/personal/phase1-surface-policy'

type AddRepoHostSelectorSlotProps = {
  hostSelection: ReturnType<typeof useAddRepoHostSelection>
  onManageHosts?: () => void
}

export function AddRepoHostSelectorSlot(props: AddRepoHostSelectorSlotProps) {
  return PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch ? (
    <AddRepoHostSelectorSlotInner {...props} />
  ) : null
}

function AddRepoHostSelectorSlotInner({
  hostSelection,
  onManageHosts
}: AddRepoHostSelectorSlotProps) {
  const t = useTranslate()
  const [addRemoteHostMode, setAddRemoteHostMode] = useState<AddRemoteHostMode | null>(null)
  const wslHostsAcceptNewWork = useWslHostsAcceptNewWork()
  const wslHostsPaused = useWslHostsPaused()

  return (
    <>
      <AddRepoHostSelector
        hosts={hostSelection.hostOptions}
        selectedHostId={hostSelection.displayedHostId}
        open={hostSelection.hostSelectorOpen}
        onOpenChange={(open) => {
          hostSelection.setHostSelectorOpen(open)
          if (open && PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
            void syncSshConfigTargetsPassively()
          }
        }}
        onSelectHost={(hostId) => void hostSelection.handleSelectAddProjectHost(hostId)}
        onConnectHost={(hostId) => void hostSelection.handleConnectAddProjectHost(hostId)}
        onAddSshHost={
          PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
            ? () => setAddRemoteHostMode('ssh')
            : undefined
        }
        onAddRemoteServer={
          PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
            ? () => setAddRemoteHostMode('server')
            : undefined
        }
        onAddWslHost={
          PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch && wslHostsAcceptNewWork
            ? () => setAddRemoteHostMode('wsl')
            : undefined
        }
        wslHostsPausedNote={wslHostsPaused ? getWslHostsPausedShortLabel(t) : undefined}
        onOpenWslHostsSetting={openWslHostsSetting}
        onManageHosts={
          PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch ? onManageHosts : undefined
        }
      />
      <AddRemoteHostDialog mode={addRemoteHostMode} onOpenChange={setAddRemoteHostMode} />
    </>
  )
}
