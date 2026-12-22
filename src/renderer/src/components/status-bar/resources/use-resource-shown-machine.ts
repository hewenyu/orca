import { useMemo } from 'react'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { appStoreActions } from '@/store/actions'
import { useTranslate } from '@/i18n/use-translate'
import { useRuntimeHostResources } from '../host-connections/use-runtime-host-resources'
import { useLocalMachineLabel } from './use-local-machine-label'

const POLL_MS = 2_000

export function useResourceShownMachine(open: boolean, resourceViewActive: boolean) {
  const localLabel = useLocalMachineLabel(open)
  const machine = useMemo(
    () => ({ shownHostId: LOCAL_EXECUTION_HOST_ID, shownLabel: localLabel }),
    [localLabel]
  )
  const serverEnvironmentId: string | null = null
  const server = useRuntimeHostResources(resourceViewActive, serverEnvironmentId, POLL_MS)
  const t = useTranslate()
  const serverProblem =
    server.result && server.result.status !== 'sampled' ? server.result.status : null
  const value0 = machine.shownLabel ?? serverEnvironmentId ?? ''
  return {
    machine,
    localLabel,
    serverEnvironmentId,
    serverHostId: serverEnvironmentId ? toRuntimeExecutionHostId(serverEnvironmentId) : null,
    serverSnapshot: server.result?.status === 'sampled' ? server.result.snapshot : null,
    serverProblem,
    serverUnknownReason:
      serverProblem === 'unreachable'
        ? t(
            'auto.components.status.bar.ResourceUsageStatusSegment.8a0472ab54',
            "Couldn't reach {{value0}}; its resources are unknown.",
            { value0 }
          )
        : serverProblem === 'update-required'
          ? t(
              'auto.components.status.bar.ResourceUsageStatusSegment.1ea066b73f',
              'Update {{value0}} to see its resources.',
              { value0 }
            )
          : undefined,
    refreshServer: server.refresh,
    showLocalMachine: () => appStoreActions.setUsageMachine(LOCAL_EXECUTION_HOST_ID)
  }
}
