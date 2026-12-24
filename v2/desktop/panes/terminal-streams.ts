import { cleanup } from 'nsh'
import type { TerminalRef } from 'nsh/base'
import {
  TerminalStreamOpcode as Op,
  type TerminalStreamFrame
} from '../../../src/shared/terminal/stream/terminal-stream-protocol'
import type { RuntimeRpcClient } from '../runtime'
import { terminalMultiplex } from '../terminal'
import { record } from '../shell/catalog'

type Stream = { accept: (frame: TerminalStreamFrame) => void; error: (error: Error) => void }
export function terminalStreams(client: RuntimeRpcClient, fail: (error: unknown) => void) {
  const targets = new Map<number, Stream>()
  let sequence = 0
  const mux = terminalMultiplex(
    client,
    (event) => {
      if (record(event) && event.type === 'end' && typeof event.streamId === 'number') {
        targets.get(event.streamId)?.error(new Error('Terminal ended'))
      }
    },
    (frame) => targets.get(frame.streamId)?.accept(frame),
    fail,
    `nsh-${crypto.randomUUID()}`
  )
  cleanup(() => {
    targets.clear()
    void mux.close().catch(() => {})
  })
  return (handle: string, terminal: TerminalRef, error: (error: Error) => void) => {
    const id = ++sequence
    let ready = false
    let attached = false
    let size: { cols: number; rows: number } | undefined
    let decoder = new TextDecoder()

    let pending = ''
    let sending = false
    let ended = false
    function stop(reason: Error) {
      ended = true
      ready = false
      pending = ''
      error(reason)
    }
    async function flush() {
      if (sending || !ready || ended || !pending) {
        return
      }
      sending = true
      try {
        while (ready && pending && targets.has(id)) {
          const data = pending
          pending = ''
          await mux.input(id, data)
        }
      } catch (cause) {
        if (targets.has(id)) {
          stop(cause instanceof Error ? cause : new Error('Cannot send terminal input.'))
        }
      } finally {
        sending = false
      }
    }
    const sendSize = () => {
      if (ready && size && size.cols > 0 && size.rows > 0) {
        void mux.resize(id, size.cols, size.rows).catch(fail)
      }
    }
    targets.set(id, {
      error: stop,
      accept(frame) {
        if (frame.opcode === Op.SnapshotStart) {
          terminal.reset()
          decoder = new TextDecoder()
        } else if (frame.opcode === Op.Output || frame.opcode === Op.SnapshotChunk) {
          terminal.write(decoder.decode(frame.payload, { stream: true }))
        } else if (frame.opcode === Op.Error) {
          stop(new Error('Terminal is no longer available.'))
        }
      }
    })
    function attach(viewport: { cols: number; rows: number }) {
      attached = true
      void mux
        .attach(id, handle, viewport)
        .then(() => {
          if (!targets.has(id) || ended) {
            return
          }
          ready = true
          if (size !== viewport) {
            sendSize()
          }
          void flush()
        })
        .catch((cause) => {
          if (targets.has(id)) {
            stop(cause instanceof Error ? cause : new Error('Terminal connection failed.'))
          }
        })
    }
    return {
      resize(next: { cols: number; rows: number }) {
        if (ended || next.cols <= 0 || next.rows <= 0) {
          return
        }
        size = next
        if (!attached) {
          // Replaying a snapshot for the wrong grid lets absolute cursor jumps overwrite history.
          attach(next)
        } else {
          sendSize()
        }
      },
      input(data: string) {
        if (ended) {
          return
        }
        if (pending.length + data.length > 256 * 1024) {
          fail(
            new Error('Terminal input is full. Wait for the connection and paste a smaller block.')
          )
          return
        }
        pending += data
        void flush()
      },
      detach() {
        ended = true
        pending = ''
        ready = false
        targets.delete(id)
        if (attached) {
          void mux.detach(id).catch(() => {})
        }
      }
    }
  }
}
