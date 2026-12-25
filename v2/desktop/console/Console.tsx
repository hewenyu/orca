/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { View, signal, effect, computed, cleanup, untracked, type Signal } from 'nsh'
import { Terminal, type TerminalRef } from 'nsh/base'
import { Label } from '../ui/controls'
import { tr } from '../i18n/language'
import type { Desktop, ShellProps } from '../shell/desktop'
import { bind, terminalShortcut } from '../shortcuts/dispatch'
import { terminalAppearance } from './appearance'
import { terminalPaint } from './terminal-sgr'
import { Find } from './Find'
import { PhoneBanner } from './PhoneBanner'
export type ConsoleActions = { find: () => void; insert: (text: string) => void }
export function Console(
  props: ShellProps & {
    handle: string
    active: boolean
    actions: Signal<ConsoleActions | undefined>
  }
) {
  const app = props.app
  const ref = signal<TerminalRef>()
  const colors = terminalAppearance(app)
  let clear: (() => void) | undefined
  const failure = signal('')
  const searching = signal(false)
  const all = signal(false)
  const find = () => searching.set(true)
  const close = () => {
    all.set(false)
    searching.set(false)
    ref()?.focus()
  }
  const fontSize = () => app.prefs.device.size('terminalSize')
  const lineHeight = () => fontSize() + app.prefs.device.size('terminalLeading')
  const family = () => app.prefs.device.choice('terminalFont')
  const active = computed(
    () =>
      props.active &&
      !app.surface() &&
      !app.documents.exiting() &&
      !app.naming() &&
      !app.filesSearchVisible()
  )
  effect(() => {
    const node = ref()
    if (active() && !searching() && node) {
      node.focus()
    }
  })
  effect(() => {
    if (active() && app.terminalShortcuts() && !searching()) {
      return bind(app, {
        'terminal.search': find,
        'terminal.clear': () => clear?.(),
        'terminal.selectAll': () => {
          all.set(true)
          find()
        }
      })
    }
  })
  cleanup(() => props.actions.set(undefined))
  let sink: ReturnType<Desktop['connect']> | undefined
  let size: { cols: number; rows: number } | undefined
  const grid = signal<{ cols: number; rows: number }>()
  const scrolled = signal(false)
  const revision = signal(0)
  function output() {
    if (untracked(searching)) {
      revision.update((v) => v + 1)
    }
  }
  effect(() => {
    const node = ref()
    const handle = props.handle
    if (!node || !handle) {
      return
    }
    failure.set('')
    const paint = terminalPaint(colors())
    const display = {
      reset() {
        node.reset()
        paint.reset()
        scrolled.set(false)
        output()
      },
      write(data: string) {
        node.write(paint.write(data))
        output()
      }
    }
    clear = display.reset
    const target = app.connect(handle, display, (error) => failure.set(tr(error.message)))
    sink = target
    all.set(false)
    searching.set(false)
    props.actions.set({
      find,
      insert(text) {
        if (sink !== target || props.handle !== handle || failure() || !props.active) {
          throw new Error(
            tr('The target terminal changed. Select the intended pane and try again.')
          )
        }
        if (app.phone.get(handle)?.driving) {
          throw new Error(tr('Your phone is in control'))
        }
        target.input(text)
      }
    })
    if (size) {
      target.resize(size)
    }
    return () => {
      clear = undefined
      target.detach()
      sink = undefined
    }
  })
  return (
    <View class="flex-1 min-h-0">
      <PhoneBanner app={app} handle={props.handle} />
      <View class="flex-1 min-h-0">
        <View
          class="flex-1 min-h-0"
          onWheel={(e) => {
            if (e.delta.y < 0) {
              scrolled.set(true)
            }
          }}
        >
          <Terminal
            testID="terminal"
            accessibilityLabel={tr('Terminal')}
            class="flex-1"
            style={{ backgroundColor: colors().background }}
            cursorStyle={{ backgroundColor: colors().cursor }}
            ref={(node) => ref.set(node)}
            fontSize={fontSize()}
            lineHeight={lineHeight()}
            fontFamily={family() === 'Monospace' ? undefined : family()}
            scrollback={app.prefs.device.size('scrollback', app.scrollback())}
            onData={(e) => {
              if (!active() || !terminalShortcut(app, e.data)) {
                if (active() && !searching()) {
                  scrolled.set(false)
                }
                sink?.input(e.data)
              }
            }}
            onResize={(e) => {
              size = e
              grid.set(e)
              output()
              sink?.resize(e)
            }}
          />
        </View>
        <If when={searching() ? ref() : undefined}>
          {(terminal) => (
            <Find
              app={app}
              all={all()}
              terminal={terminal()}
              active={active()}
              close={close}
              revision={revision()}
              grid={grid()}
              scrolled={scrolled()}
              restore={() => scrolled.set(false)}
              fontSize={fontSize()}
              lineHeight={lineHeight()}
            />
          )}
        </If>
      </View>
      <If when={failure()}>
        <Label ink="destructive">{failure()}</Label>
      </If>
    </View>
  )
}
