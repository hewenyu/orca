import { cleanup, colorScheme, signal } from 'nsh'
import { terminalColors, terminalSelection } from '../../desktop/console/terminal-colors'
import { terminalPaint } from '../../desktop/console/terminal-sgr'
import type { TerminalRef } from 'nsh/base'
import { TerminalStreamOpcode as Op } from '../../../src/shared/terminal/stream/terminal-stream-protocol'
import { terminalMultiplex } from '../../desktop/terminal'
import { record, records } from '../../desktop/shell/records'
import { tr } from '../../desktop/i18n/language'
import type { Context } from './resource'

export async function listTerminals(ctx: Context, cancel: AbortSignal) {
  const result = await ctx.client.call(
    'terminal.list',
    { worktree: ctx.worktree, includePreview: false },
    16000,
    cancel
  )
  if (!record(result) || !Array.isArray(result.terminals)) {
    throw new Error('Terminal list unavailable.')
  }
  return records(result.terminals).flatMap((row) => {
    if (typeof row.handle !== 'string' || !row.handle || !row.ptyId) {
      return []
    }
    const title = [row.title, row.name, row.command, row.shell].find(
      (item): item is string => typeof item === 'string' && !!item.trim()
    )
    return [
      {
        handle: row.handle,
        title: title ?? tr('Terminal'),
        cwd: typeof row.cwd === 'string' ? row.cwd : ''
      }
    ]
  })
}

export async function newTerminal(ctx: Context) {
  const reply = await ctx.client.call(
    'session.tabs.createTerminal',
    {
      worktree: ctx.worktree,
      clientMutationId: crypto.randomUUID(),
      activate: false,
      select: true,
      navigation: 'caller'
    },
    60000
  )
  if (!record(reply) || !record(reply.tab) || reply.tab.type !== 'terminal') {
    throw new Error('Could not open a terminal.')
  }
  const { terminal, title } = reply.tab
  return typeof terminal === 'string' && terminal
    ? { handle: terminal, title: typeof title === 'string' && title ? title : tr('Terminal') }
    : undefined
}

type Size = { cols: number; rows: number }
export function channel(ctx: Context, handle: string) {
  const palette = terminalColors(terminalSelection('', colorScheme() === 'light'), undefined, true)
  const paint = terminalPaint(palette)
  const identity = { id: `nsh-mobile-${crypto.randomUUID()}`, type: 'mobile' as const }
  const error = signal('')
  const ready = signal(false)
  const fitting = signal(false)
  const fit = signal(false)
  const size = signal<Size>()
  let terminal: TerminalRef | undefined
  let started = false
  let disposed = false
  let decoder = new TextDecoder()
  function fail(problem: unknown) {
    if (disposed) {
      return
    }
    ready.set(false)
    error.set(problem instanceof Error ? problem.message : 'Terminal ended')
  }
  const mux = terminalMultiplex(
    ctx.client,
    (event) => {
      if (!disposed && record(event) && event.type === 'end') {
        fail(new Error('Terminal ended'))
      }
    },
    (frame) => {
      if (disposed || !terminal) {
        return
      }
      if (frame.opcode === Op.SnapshotStart) {
        terminal.reset()
        paint.reset()
        decoder = new TextDecoder()
      } else if (frame.opcode === Op.Output || frame.opcode === Op.SnapshotChunk) {
        terminal.write(paint.write(decoder.decode(frame.payload, { stream: true })))
      } else if (frame.opcode === Op.Error || frame.opcode === Op.WriteUnavailable) {
        fail(new Error('Terminal is no longer available.'))
      }
    },
    fail,
    identity.id,
    identity.type
  )
  cleanup(() => {
    disposed = true
    void mux.close().catch(() => {})
  })

  async function mode(auto: boolean) {
    if (disposed || !ready() || fitting()) {
      return
    }
    fitting.set(true)
    try {
      await ctx.client.call('terminal.setDisplayMode', {
        terminal: handle,
        mode: auto ? 'auto' : 'desktop',
        viewport: size(),
        client: identity
      })
      fit.set(auto)
      error.set('')
    } catch (problem) {
      error.set(problem instanceof Error ? problem.message : 'Unable to resize terminal.')
    } finally {
      fitting.set(false)
    }
  }
  function attach() {
    const viewport = size()
    if (!terminal || started || !viewport || disposed) {
      return
    }
    started = true
    void mux
      .attach(1, handle, viewport)
      .then(async () => {
        if (disposed || error()) {
          return
        }
        ready.set(true)
        await mode(true)
      })
      .catch(fail)
  }
  return {
    palette,
    ready,
    fit,
    fitting,
    size,
    error,
    mode,
    mount(node: TerminalRef) {
      terminal = node
      attach()
    },
    resize(viewport: Size) {
      if (disposed || viewport.cols <= 0 || viewport.rows <= 0) {
        return
      }
      size.set(viewport)
      if (!started) {
        attach()
      } else if (ready() && fit()) {
        void mux.resize(1, viewport.cols, viewport.rows).catch(fail)
      }
    },
    input(text: string) {
      if (disposed || !ready() || !text) {
        return
      }
      void mux.input(1, text).catch(fail)
    },
    text: () => terminal?.text()
  }
}
