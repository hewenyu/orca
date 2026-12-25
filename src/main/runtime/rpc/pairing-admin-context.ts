import type {
  PairingCreateOfferParams,
  PairingCreateOfferResult
} from '../../../shared/remote-runtime/pairing/pairing-create-offer-contract'
import type {
  PairingListDevicesResult,
  PairingRevokeDeviceResult
} from '../../../shared/remote-runtime/pairing/pairing-device-admin-contract'

// Only the host owner's local transport provides pairing administration.
export type PairingAdminRpcContext = {
  observeDevices?: (callback: () => void) => () => void
  listenerHost?: string
  mobileAccess?: {
    readonly address: string | null
    set(address: string | null): Promise<void>
  }
  create(
    params: PairingCreateOfferParams,
    createdByDeviceId?: string,
    /** The desktop installation whose terminal asked: the phone that pairs is named by it. */
    createdByClientInstanceId?: string
  ): Promise<PairingCreateOfferResult>
  listDevices(): PairingListDevicesResult
  revokeDevice(deviceId: string): PairingRevokeDeviceResult
}
