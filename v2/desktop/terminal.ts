import {
  TerminalStreamOpcode as Op,
  decodeTerminalStreamFrame,
  encodeTerminalStreamFrame,
  encodeTerminalStreamJson,
  encodeTerminalStreamText,
  type TerminalStreamFrame
} from '../../src/shared/terminal/stream/terminal-stream-protocol'
import type { RuntimeRpcClient } from './runtime'

type Stream = {
  id: number
  wireId: number
  terminal: string
  viewport?: { cols: number; rows: number }
  attached: boolean
  settle: (error?: Error) => void
}

export function terminalMultiplex(
  client: RuntimeRpcClient,
  onEvent: (value: unknown) => void,
  onFrame: (frame: TerminalStreamFrame) => void,
  onError: (error: Error) => void,
  clientId: string,
  clientType: 'desktop' | 'mobile' = 'desktop'
) {
  if (client.onBinary) {
    throw new Error('Binary channel already in use')
  }
  const streams = new Map<number, Stream>()
  const byWireId = new Map<number, Stream>()
  let nextWireId = 0
  let closed = false
  let ready = false
  const write = (opcode: Op, streamId: number, payload: Uint8Array) =>
    client.sendBinary(encodeTerminalStreamFrame({ opcode, streamId, payload, seq: 0 }))

  function forget(stream: Stream, error: Error) {
    if (streams.get(stream.id) !== stream) {
      return
    }
    streams.delete(stream.id)
    byWireId.delete(stream.wireId)
    stream.settle(error)
  }
  function subscribe(stream: Stream) {
    void write(
      Op.Subscribe,
      0,
      encodeTerminalStreamJson({
        streamId: stream.wireId,
        terminal: stream.terminal,
        viewport: stream.viewport,
        client: { id: clientId, type: clientType }
      })
    ).catch((error) => forget(stream, error))
  }
  function binary(data: Uint8Array) {
    const frame = decodeTerminalStreamFrame(data)
    const stream = frame && byWireId.get(frame.streamId)
    if (!frame || !stream) {
      return
    }
    if (frame.opcode === Op.Error && !stream.attached) {
      forget(stream, new Error('Terminal subscription failed'))
    }
    try {
      onFrame({ ...frame, streamId: stream.id })
    } catch (error) {
      onError(error instanceof Error ? error : new Error('Terminal frame failed'))
    }
  }
  function release(error: Error) {
    closed = true
    clearTimeout(handshake)
    if (client.onBinary === binary) {
      client.onBinary = undefined
    }
    for (const stream of streams.values()) {
      forget(stream, error)
    }
  }
  const stop = client.subscribe(
    'terminal.multiplex',
    {},
    (value) => {
      if (value && typeof value === 'object' && 'type' in value) {
        if (value.type === 'ready' && !ready) {
          clearTimeout(handshake)
          ready = true
          for (const stream of streams.values()) {
            subscribe(stream)
          }
        } else if ('streamId' in value && typeof value.streamId === 'number') {
          const stream = byWireId.get(value.streamId)
          if (!stream) {
            return
          }
          if (value.type === 'subscribed') {
            stream.attached = true
            stream.settle()
          } else if (value.type === 'end') {
            forget(stream, new Error('Terminal ended'))
          }
          onEvent({ ...value, streamId: stream.id })
          return
        }
      }
      onEvent(value)
    },
    (error) => {
      release(error)
      onError(error)
    }
  )
  const handshake = setTimeout(() => {
    const error = new Error('Terminal channel timed out')
    release(error)
    void stop().catch(onError)
    onError(error)
  }, 30000)
  client.onBinary = binary

  async function detach(id: number, reason = new Error('Terminal detached')) {
    const stream = streams.get(id)
    if (!stream) {
      throw new Error('Terminal stream not attached')
    }
    forget(stream, reason)
    if (ready) {
      await write(Op.Unsubscribe, stream.wireId, new Uint8Array())
    }
  }
  function attach(id: number, terminal: string, viewport?: { cols: number; rows: number }) {
    return new Promise<void>((resolve, reject) => {
      if (
        closed ||
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !terminal ||
        streams.has(id) ||
        nextWireId >= 0xffffffff
      ) {
        throw new Error('Invalid terminal subscription')
      }
      const timer = setTimeout(() => {
        void detach(id, new Error('Terminal subscription timed out')).catch(onError)
      }, 30000)
      const stream: Stream = {
        id,
        wireId: ++nextWireId,
        terminal,
        viewport,
        attached: false,
        settle(error) {
          clearTimeout(timer)
          if (error) {
            reject(error)
          } else {
            resolve()
          }
        }
      }
      streams.set(id, stream)
      byWireId.set(stream.wireId, stream)
      if (ready) {
        subscribe(stream)
      }
    })
  }
  async function send(opcode: Op, id: number, payload: Uint8Array) {
    const stream = streams.get(id)
    if (!stream?.attached) {
      throw new Error('Terminal stream not attached')
    }
    await write(opcode, stream.wireId, payload)
  }
  return {
    attach,
    input: (id: number, text: string) => send(Op.Input, id, encodeTerminalStreamText(text)),
    resize: (id: number, cols: number, rows: number) =>
      send(Op.Resize, id, encodeTerminalStreamJson({ cols, rows })),
    detach,
    close: async () => {
      if (!closed) {
        release(new Error('Terminal channel closed'))
        await stop()
      }
    }
  }
}
