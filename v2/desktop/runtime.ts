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
        if (response.ok) {
          pending.accept(response.result)
        } else {
          pending.fail(new Error(response.error?.message ?? 'RPC failed'))
        }
      }
    } catch (error) {
      if (!this.stopped) {
        const reason = error instanceof Error ? error : new Error('Connection failed')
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
    this.socket.write(data).catch((error) => {
      if (this.pending.delete(id)) {
        pending.fail(error)
      }
    })
    return id
  }

  call(method: string, params: unknown = {}, timeout = 30000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = this.send(method, params, {
        stream: false,
        accept: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        fail: (error) => {
          clearTimeout(timer)
          reject(error)
        }
      })
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) {
          return
        }
        reject(new Error(`${method} timed out`))
        if (method !== 'rpc.cancel') {
          void this.call('rpc.cancel', { id }).catch(() => {})
        }
      }, timeout)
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

  sendBinary(data: Uint8Array) {
    return this.socket.write(data)
  }

  close(reason = new Error('Connection closed')) {
    if (this.stopped) {
      return
    }
    this.stopped = true
    for (const request of this.pending.values()) {
      request.fail(reason)
    }
    this.pending.clear()
    void this.socket.close().catch(() => {})
  }
}
