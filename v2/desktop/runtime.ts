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

export class RuntimeRpcClient {
  private sequence = 0
  private pending = new Map<string, Pending>()
  private stopped = false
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
          notify(pending, new Error(response.error?.message ?? 'RPC failed'))
          continue
        }
        try {
          pending.accept(response.result)
        } catch (error) {
          if (this.pending.delete(response.id)) {
            this.cancel(response.id)
          }
          notify(pending, failure(error))
        }
      }
    } catch (error) {
      if (!this.stopped) {
        const reason = failure(error)
        this.close(reason)
        this.onDisconnect?.(reason)
      }
    }
  }

  private send(method: string, params: unknown, pending: Pending) {
    if (this.stopped) {
      throw new Error('Connection closed')
    }
    const id = String(++this.sequence)
    const data = JSON.stringify({ id, method, params })
    this.pending.set(id, pending)
    try {
      this.socket.write(data).catch((error) => {
        if (this.pending.delete(id)) {
          notify(pending, failure(error))
        }
      })
    } catch (error) {
      this.pending.delete(id)
      throw error
    }
    return id
  }

  private cancel(id: string) {
    void this.call('rpc.cancel', { id }).catch(() => {})
  }

  call(
    method: string,
    params: unknown = {},
    timeout = 30000,
    signal?: AbortSignal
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
          this.cancel(id)
        }
      }
      const id = this.send(method, params, {
        stream: false,
        accept: (value) => {
          finish()
          resolve(value)
        },
        fail: (error) => {
          finish()
          reject(error)
        }
      })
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
        await this.call('rpc.cancel', { id })
      }
    }
  }

  async sendBinary(data: Uint8Array) {
    if (this.stopped) {
      throw new Error('Connection closed')
    }
    await this.socket.write(data)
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
