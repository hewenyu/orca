import { runKeyedSerializedOperation } from '../../../../../../shared/concurrency/keyed-serialized-operations'
import type { PairingAdminRpcContext } from '../../../core'
import type { MobileSocketWiring } from '../../../mobile/mobile-socket-wiring'
import { WebSocketTransport } from '../../../transports/websocket/ws-transport'
import { PublicSourceRefusal } from '../../../transports/websocket/source-admission/ws-network-source-guard'
import { DEFAULT_WS_PORT, formatWsEndpoint } from '../../runtime-rpc-pairing-types'
import { getPairingNetworkInterfaces } from './pairing-network-interfaces'

type Listener = {
  address: string
  transport: WebSocketTransport
  detach: () => void
  offerId?: string
}

export class DesktopMobileListener {
  private readonly queue = new Map<string, Promise<void>>()
  private current?: Listener
  private port = DEFAULT_WS_PORT
  private stopping = false

  constructor(
    private readonly wiring: () => MobileSocketWiring | null,
    private readonly changed: () => void,
    private readonly discardPending: (deviceId: string) => void
  ) {}

  get address(): string | null {
    return this.current?.address ?? null
  }

  get endpoint(): string | null {
    return this.current
      ? formatWsEndpoint(this.current.address, this.current.transport.resolvedPort)
      : null
  }

  admin(base: PairingAdminRpcContext): PairingAdminRpcContext {
    return {
      ...base,
      mobileAccess: this,
      listDevices: () => ({ ...base.listDevices(), mobileAddress: this.address }),
      create: (params, device, client) => {
        if (params.scope !== 'mobile' || params.relay || !params.address) {
          return base.create(params, device, client)
        }
        return runKeyedSerializedOperation(this.queue, 'listener', async () => {
          const listener = this.current
          if (this.stopping || !listener || listener.address !== params.address) {
            return {
              available: false as const,
              reason: 'network_exposure_failed',
              guidance: 'Enable mobile access on the selected network first.'
            }
          }
          const address = formatWsEndpoint(listener.address, listener.transport.resolvedPort)
          const result = await base.create({ ...params, address }, device, client)
          if (result.available) {
            listener.offerId = result.deviceId
          }
          return result
        })
      }
    }
  }

  set(address: string | null): Promise<void> {
    return runKeyedSerializedOperation(this.queue, 'listener', async () => {
      if (this.address === address) {
        return
      }
      if (!address) {
        await this.close()
        return
      }
      const wiring = this.wiring()
      if (this.stopping || !wiring) {
        throw new Error('Pairing unavailable')
      }
      if (this.current) {
        throw new Error('Turn off mobile access before changing networks.')
      }
      const adapters = await getPairingNetworkInterfaces('::')
      if (!adapters.some((item) => item.address === address)) {
        throw new Error('The selected network is no longer available.')
      }
      const transport = new WebSocketTransport({
        host: address,
        port: this.port,
        sourceGuard: new PublicSourceRefusal()
      })
      const detach = wiring.attachTransport(transport, (ws) => ({
        ...transport.peerSourceOf(ws),
        mobileOnly: true
      }))
      try {
        await transport.start()
        if (this.stopping) {
          throw new Error('Pairing unavailable')
        }
        this.port = transport.resolvedPort
        this.current = { transport, address, detach }
      } catch (error) {
        detach()
        await transport.stop()
        throw error
      }
      this.changed()
    })
  }

  stop(): Promise<void> {
    this.stopping = true
    return runKeyedSerializedOperation(this.queue, 'listener', () => this.close())
  }

  private async close() {
    const listener = this.current
    if (!listener) {
      return
    }
    try {
      await listener.transport.stop()
    } finally {
      listener.detach()
      this.current = undefined
      if (listener.offerId) {
        this.discardPending(listener.offerId)
      }
      this.changed()
    }
  }
}
