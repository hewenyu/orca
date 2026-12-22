import { BACKEND_DOCUMENT_RPC_LIMITS } from '../../shared/backend/backend-runtime-contract'
import {
  demuxBackendPort,
  isDirectMethod,
  allowsTerminalChannel,
  type BackendStreamFrame
} from '../../shared/backend/backend-terminal-port-contract'
import {
  BackendDocumentAdmissionSchema,
  type BackendDocumentRetirement,
  type BackendDocumentBinding
} from '../../shared/backend/backend-service-contract'
import {
  BackendPortRpc,
  type BackendPort,
  type BackendPortRpcOptions
} from '../../shared/backend/backend-port-rpc'

export type BackendDocumentOperation = (
  binding: BackendDocumentBinding,
  method: string,
  params: unknown,
  signal: AbortSignal
) => Promise<unknown>

export type BackendDocumentDirect = {
  onAdmit?(binding: BackendDocumentBinding, send: (frame: BackendStreamFrame) => boolean): void
  closeRetired?(documentId: string): void
  invoke: BackendDocumentOperation
  onRetire?(binding: BackendDocumentBinding, reason: BackendDocumentRetirement['reason']): void
  onStream(binding: BackendDocumentBinding, frame: BackendStreamFrame): void
}

/** Ports main admitted for this incarnation, keyed by the document id main minted. */
export class BackendDocumentPeers {
  private readonly peers = new Map<
    string,
    {
      binding: BackendDocumentBinding
      peer: BackendPortRpc
      transport: ReturnType<typeof demuxBackendPort>
      runtime: boolean
      reason?: BackendDocumentRetirement['reason']
    }
  >()

  constructor(
    private readonly incarnation: string,
    private readonly direct: BackendDocumentDirect,
    private readonly rpcOptions?: BackendPortRpcOptions
  ) {}

  get size(): number {
    return this.peers.size
  }

  has(documentId: string): boolean {
    return this.peers.has(documentId)
  }

  admit(message: unknown, port: BackendPort, runtime = false): boolean {
    const admission = BackendDocumentAdmissionSchema.safeParse(message)
    if (!admission.success || admission.data.incarnation !== this.incarnation) {
      port.close()
      return false
    }
    const binding: BackendDocumentBinding = {
      ...admission.data.document,
      incarnation: this.incarnation
    }
    if (this.peers.has(binding.id) || (binding.role === 'main') !== (binding.trust === 'full')) {
      port.close()
      return false
    }
    const transport = demuxBackendPort(
      port,
      'toBackend',
      (frame) => {
        if (!runtime || !this.direct || !allowsTerminalChannel(binding, frame.c)) {
          return false
        }
        peer.notePeerActivity()
        this.direct.onStream(binding, frame)
        return true
      },
      () => peer.close()
    )
    const peer = new BackendPortRpc(
      transport,
      this.incarnation,
      async (method, params, signal) => {
        if (runtime && isDirectMethod(method) && allowsTerminalChannel(binding, method)) {
          return this.direct.invoke(binding, method, params, signal)
        }
        throw new Error('This operation is not available to Yueban IDE windows.')
      },
      () => {
        const current = this.peers.get(binding.id)
        if (current?.peer !== peer) {
          return
        }
        this.peers.delete(binding.id)
        if (runtime) {
          // Losing the document port alone does not establish that the window closed.
          this.direct?.onRetire?.(binding, current.reason ?? 'replaced')
        }
      },
      undefined,
      runtime ? { limits: BACKEND_DOCUMENT_RPC_LIMITS, ...this.rpcOptions } : this.rpcOptions
    )
    this.peers.set(binding.id, { binding, peer, transport, runtime })
    if (runtime) {
      this.direct?.onAdmit?.(binding, (frame) => this.sendStream(binding, frame))
    }
    return true
  }

  sendStream(binding: BackendDocumentBinding, frame: BackendStreamFrame): boolean {
    const current = this.peers.get(binding.id)
    if (
      !current?.runtime ||
      current.binding !== binding ||
      !allowsTerminalChannel(binding, frame.c)
    ) {
      return false
    }
    return current.transport.sendStream(frame)
  }

  retire(documentId: string, reason: BackendDocumentRetirement['reason']): void {
    const current = this.peers.get(documentId)
    if (current) {
      current.reason ??= reason
      current.peer.close()
    } else if (reason === 'closed') {
      this.direct?.closeRetired?.(documentId)
    }
  }

  closeAll(): void {
    for (const id of this.peers.keys()) {
      this.retire(id, 'closed')
    }
  }
}
