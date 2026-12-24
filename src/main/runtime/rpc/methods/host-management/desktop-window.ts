import {
  DESKTOP_OPEN_MOBILE_PAIRING_METHOD,
  DesktopOpenMobilePairingParamsSchema
} from '../../../../../shared/remote-runtime/pairing/paired-desktop-mobile-offer-contract'
import { defineMethod } from '../../core'
import {
  requestBackgroundWindowOpen,
  requestMobilePairingUiOpen
} from '../../../../window/activation/background-window-open'
import {
  PERSONAL_PHASE1_SURFACES,
  remotePairingDisabledMessage
} from '../../../../../shared/personal/phase1-surface-policy'
import { throwPhase1SurfaceDisabled } from '../phase1-disabled-rpc-methods'

export const DESKTOP_WINDOW_METHODS = [
  // `orca open` asks the running app instead of relaunching it, which would hand it the foreground.
  defineMethod({
    name: 'desktop.openWindowInBackground',
    permission: 'desktop-control',
    share: 'not-shared',
    params: null,
    handler: async () => ({ requested: requestBackgroundWindowOpen() })
  }),
  // Opens Settings > Mobile on screen; owner desktop only, never mints or returns credentials.
  defineMethod({
    name: DESKTOP_OPEN_MOBILE_PAIRING_METHOD,
    permission: 'desktop-control',
    share: 'not-shared',
    params: DesktopOpenMobilePairingParamsSchema,
    handler: ({ environmentId }, ctx) => {
      if (
        !PERSONAL_PHASE1_SURFACES.mobileRemoteControl &&
        !PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ) {
        throwPhase1SurfaceDisabled(remotePairingDisabledMessage())
      }
      if (
        !PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch &&
        environmentId !== undefined &&
        environmentId !== 'local'
      ) {
        throwPhase1SurfaceDisabled(remotePairingDisabledMessage())
      }
      if (ctx.callerScope && ctx.callerScope.kind !== 'owner') {
        throw new Error('desktop_owner_required')
      }
      return {
        opened: requestMobilePairingUiOpen(environmentId),
        host: environmentId ?? 'local'
      }
    }
  })
]
