import { isOrchestrationMutation } from '../../src/shared/orchestration/orchestration-rpc-contract'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../src/shared/orchestration/orchestration-runtime-capabilities'

export type RuntimeSocket = {
  write(data: string | Uint8Array): Promise<void>
  read(): Promise<string | Uint8Array | null>
  close(): Promise<void>
}

type Pending = {
  accept: (value: unknown) => void
  fail: (error: Error) => void
  stream: boolean | 'multiplex'
}

function failure(error: unknown) {
  return error instanceof Error ? error : new Error('Runtime connection failed')
}

function notify(pending: Pending, error: Error) {
  try {
    pending.fail(error)
  } catch {
    console.error('Runtime error handler failed')
  }
}

export class RuntimeRefusal extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message)
  }
}

function orchestration(method: string, params: unknown, requestId?: string) {
  if (!method.startsWith('orchestration.')) {
    return
  }
  return {
    orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
    ...(isOrchestrationMutation(method, params)
      ? { orchestrationRequestId: requestId ?? crypto.randomUUID() }
      : {})
  }
}

export class RuntimeRpcClient {
  private sequence = 0
  private pending = new Map<string, Pending>()
  private stopped = false
  private writing = Promise.resolve()
  private queued = 0
  onBinary?: (data: Uint8Array) => void
  onDisconnect?: (error: Error) => void

  private readonly socket: RuntimeSocket

  constructor(socket: RuntimeSocket) {
    this.socket = socket
    void this.receive()
  }

  private async receive() {
    try {
      while (!this.stopped) {
        const data = await this.socket.read()
        if (data === null) {
          throw new Error('Daemon disconnected')
        }
        if (typeof data !== 'string') {
          this.onBinary?.(data)
          continue
        }
        const response = JSON.parse(data)
        const pending = this.pending.get(response.id)
        if (!pending) {
          continue
        }
        if (
          !response.ok ||
          !pending.stream ||
          !response.streaming ||
          (pending.stream !== 'multiplex' && response.result?.type === 'end')
        ) {
          this.pending.delete(response.id)
        }
        if (!response.ok) {
          notify(
            pending,
            new RuntimeRefusal(response.error?.message ?? 'RPC failed', response.error?.code)
          )
          continue
        }
        try {
          pending.accept(response.result)
        } catch (error) {
          if (this.pending.delete(response.id)) {
            void this.cancel(response.id)
          }
          notify(pending, failure(error))
        }
      }
    } catch (error) {
      this.disconnect(failure(error))
    }
  }

  private disconnect(reason: Error) {
    if (!this.stopped) {
      this.close(reason)
      this.onDisconnect?.(reason)
    }
  }

  private write(data: string | Uint8Array, id?: string) {
    if (this.queued >= 1024) {
      const error = new Error('Runtime write backlog exceeded.')
      this.disconnect(error)
      throw error
    }
    this.queued++
    const job = this.writing
      .then(async () => {
        if (this.stopped) {
          throw new Error('Connection closed')
        }
        if (!id || this.pending.has(id)) {
          await this.socket.write(data)
        }
      })
      .catch((error) => {
        this.disconnect(failure(error))
        throw error
      })
      .finally(() => {
        this.queued--
      })
    this.writing = job.catch(() => {})
    return job
  }

  private send(method: string, params: unknown, pending: Pending, requestId?: string) {
    if (this.stopped) {
      throw new Error('Connection closed')
    }
    const id = String(++this.sequence)
    const data = JSON.stringify({ id, method, params, ...orchestration(method, params, requestId) })
    void this.write(data, id)
    this.pending.set(id, pending)
    return id
  }

  private async cancel(id: string) {
    try {
      await this.call('rpc.cancel', { id })
    } catch (error) {
      this.disconnect(failure(error))
    }
  }

  call(
    method: string,
    params: unknown = {},
    timeout = 30000,
    signal?: AbortSignal,
    orchestrationRequestId?: string
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted()
      const finish = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
      const abort = () => {
        if (!this.pending.delete(id)) {
          return
        }
        finish()
        reject(signal?.reason ?? new Error(`${method} timed out`))
        if (method !== 'rpc.cancel') {
          void this.cancel(id)
        }
      }
      const id = this.send(
        method,
        params,
        {
          stream: false,
          accept: (value) => {
            finish()
            resolve(value)
          },
          fail: (error) => {
            finish()
            reject(error)
          }
        },
        orchestrationRequestId
      )
      const timer = setTimeout(abort, timeout)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }

  subscribe(method: string, params: unknown, accept: Pending['accept'], fail: Pending['fail']) {
    const id = this.send(method, params, {
      stream: method === 'terminal.multiplex' ? 'multiplex' : true,
      accept,
      fail
    })
    return async () => {
      if (this.pending.delete(id)) {
        await this.cancel(id)
      }
    }
  }

  async sendBinary(data: Uint8Array) {
    if (this.stopped) {
      throw new Error('Connection closed')
    }
    await this.write(data)
  }

  close(reason = new Error('Connection closed')) {
    if (this.stopped) {
      return
    }
    this.stopped = true
    this.onBinary = undefined
    const requests = [...this.pending.values()]
    this.pending.clear()
    for (const request of requests) {
      notify(request, reason)
    }
    void this.socket.close().catch(() => {})
  }
}
