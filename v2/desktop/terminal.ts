import {
  TerminalStreamOpcode as Op,
  decodeTerminalStreamFrame,
  encodeTerminalStreamFrame,
  encodeTerminalStreamJson,
  encodeTerminalStreamText,
  type TerminalStreamFrame
} from '../../src/shared/terminal/stream/terminal-stream-protocol'
import type { RuntimeRpcClient } from './runtime'

export function terminalMultiplex(
  client: RuntimeRpcClient,
  onEvent: (value: unknown) => void,
  onFrame: (frame: TerminalStreamFrame) => void,
  onError: (error: Error) => void,
  clientId: string
) {
  if (client.onBinary) {
    throw new Error('Binary channel already in use')
  }
  const stop = client.subscribe('terminal.multiplex', {}, onEvent, onError)
  client.onBinary = (data) => {
    const frame = decodeTerminalStreamFrame(data)
    if (frame) {
      onFrame(frame)
    }
  }
  const send = (opcode: Op, streamId: number, payload: Uint8Array) =>
    client.sendBinary(encodeTerminalStreamFrame({ opcode, streamId, payload, seq: 0 }))
  return {
    attach: (streamId: number, terminal: string) =>
      send(
        Op.Subscribe,
        0,
        encodeTerminalStreamJson({ streamId, terminal, client: { id: clientId, type: 'desktop' } })
      ),
    input: (id: number, text: string) => send(Op.Input, id, encodeTerminalStreamText(text)),
    resize: (id: number, cols: number, rows: number) =>
      send(Op.Resize, id, encodeTerminalStreamJson({ cols, rows })),
    detach: (id: number) => send(Op.Unsubscribe, id, new Uint8Array()),
    close: async () => {
      client.onBinary = undefined
      await stop()
    }
  }
}
