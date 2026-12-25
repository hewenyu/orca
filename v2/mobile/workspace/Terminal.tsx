/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { cleanup, Clipboard, effect, platform, Scroll, signal, untracked, View } from 'nsh'
import { Button, Input, Terminal } from 'nsh/base'
import { Haptics, InputAccessoryView, isAvailable } from 'nsh/mobile'
import { tr } from '../../desktop/i18n/language'
import {
  Action,
  Body,
  colors,
  Empty,
  Group,
  Label,
  Row,
  Tool,
  Warning,
  notice
} from '../ui/controls'
import { workspaceKey } from '../buffers'
import { resource, type Context } from './resource'
import { channel, listTerminals, newTerminal } from './terminal-channel'

export function Terminals(props: { ctx: Context }) {
  const ctx = props.ctx
  const { phone, session, place } = ctx
  const terms = resource((cancel) => listTerminals(ctx, cancel))
  const creating = signal(false)
  const error = signal('')
  const open = (item: { handle: string; title: string }) =>
    phone.push({ session, place, name: 'terminal', ...item })
  let live = true
  let visited = false
  cleanup(() => {
    live = false
  })
  effect(() => {
    const top = phone.stack.routes().at(-1)?.name === 'terminals'
    if (top && visited) {
      untracked(() => void terms.refresh())
    }
    visited = true
  })
  async function create() {
    if (creating()) {
      return
    }
    creating.set(true)
    error.set('')
    const route = phone.stack.routes().at(-1)
    try {
      const result = await newTerminal(ctx)
      if (!live) {
        return
      }
      if (result && phone.stack.routes().at(-1) === route) {
        open(result)
      } else {
        await terms.refresh()
      }
    } catch (problem) {
      error.set(notice(problem))
    } finally {
      creating.set(false)
    }
  }
  return (
    <Body>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Label size={14} ink="sub" grow lines={1}>
          {place.title}
        </Label>
        <Tool
          id="refresh-terminals"
          label="Refresh"
          glyph="RefreshCw"
          disabled={terms.pending()}
          onPress={() => void terms.refresh()}
        />
      </View>
      <Warning message={error() || terms.error()} />
      <If
        when={terms.result()?.length}
        else={
          <Empty
            title={terms.pending() ? 'Loading…' : 'No terminals'}
            message=""
            glyph="Terminal"
          />
        }
      >
        <Group>
          <Each of={terms.result()} key={(item) => item.handle}>
            {(item, i) => (
              <Row
                id={`term-${i()}`}
                glyph="Terminal"
                title={item().title}
                subtitle={item().cwd}
                onPress={() => open(item())}
              />
            )}
          </Each>
        </Group>
      </If>
      <Action
        id="create-terminal"
        title={creating() ? 'Opening…' : 'New terminal'}
        glyph="Plus"
        primary
        disabled={creating()}
        onPress={() => void create()}
      />
    </Body>
  )
}

const keys = [
  ['Esc', '\x1b'],
  ['Tab', '\t'],
  ['^C', '\x03'],
  ['↑', '\x1b[A'],
  ['↓', '\x1b[B'],
  ['←', '\x1b[D'],
  ['→', '\x1b[C'],
  ['^D', '\x04'],
  ['^L', '\x0c'],
  ['^Z', '\x1a'],
  ['Home', '\x1b[H'],
  ['End', '\x1b[F'],
  ['⌫', '\x7f']
] as const
function Keys(props: { input: (text: string) => void; enabled: boolean }) {
  return (
    <Scroll
      horizontal
      style={{ height: 52, flexShrink: 0, backgroundColor: colors().base }}
      contentStyle={{ flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 8 }}
    >
      <Each of={keys}>
        {(key) => (
          <Button
            testID={`key-${key()[0]}`}
            accessibilityLabel={key()[0]}
            disabled={!props.enabled}
            onPress={() => {
              if (isAvailable) {
                Haptics.impact('light')
              }
              props.input(key()[1])
            }}
            style={{
              height: 44,
              minWidth: 46,
              borderRadius: 9,
              paddingHorizontal: 8,
              justifyContent: 'center',
              alignItems: 'center',
              backgroundColor: colors().raised
            }}
            activeStyle={{ opacity: 0.55 }}
          >
            <Label size={16} weight={500}>
              {key()[0]}
            </Label>
          </Button>
        )}
      </Each>
    </Scroll>
  )
}

export function Console(props: { ctx: Context; handle: string }) {
  const { ctx, handle } = props
  const term = channel(ctx, handle)
  const key = JSON.stringify([workspaceKey(ctx.place), handle])
  const { commands } = ctx.session.saved
  const draft = signal(commands.get(key) ?? '')
  function edit(value: string) {
    if (value) {
      commands.set(key, value)
    } else {
      commands.delete(key)
    }
    draft.set(value)
  }
  const error = signal('')
  const copied = signal(false)
  const size = ctx.phone.prefs.font
  const input = term.input
  function enter() {
    if (!term.ready()) {
      return
    }
    input(`${draft()}\r`)
    edit('')
  }
  async function copy() {
    try {
      const text = await term.text()
      if (text) {
        await Clipboard.writeText(text)
      }
      copied.set(!!text)
    } catch (problem) {
      error.set(notice(problem))
    }
  }
  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 12,
          gap: 4,
          height: 44
        }}
      >
        <Label id={term.ready() ? 'pty-ready' : 'pty-pending'} grow ink="sub" size={13}>
          {term.ready()
            ? `${term.size()?.cols} × ${term.size()?.rows}`
            : tr(term.error() ? 'Offline' : 'Connecting…')}
        </Label>
        <Tool
          id="copy-terminal"
          label="Copy terminal"
          glyph={copied() ? 'Check' : 'Copy'}
          onPress={() => void copy()}
        />
        <Tool
          id="phone-fit"
          label={term.fit() ? 'Use desktop size' : 'Fit to phone'}
          glyph={term.fit() ? 'Smartphone' : 'Monitor'}
          disabled={!term.ready() || term.fitting()}
          onPress={() => void term.mode(!term.fit())}
        />
      </View>
      <Warning message={error() || term.error()} />
      <Terminal
        testID="pty"
        accessibilityLabel={tr('Terminal')}
        style={{ flex: 1, backgroundColor: term.palette.background }}
        cursorStyle={{ backgroundColor: term.palette.cursor }}
        ref={term.mount}
        scrollback={4000}
        fontSize={size()}
        lineHeight={size() + 4}
        onData={(event) => input(event.data)}
        onResize={term.resize}
      />
      <If when={platform.os === 'ios'} else={<Keys input={input} enabled={term.ready()} />}>
        <InputAccessoryView
          nativeID="terminal-keys"
          style={{ height: 52, backgroundColor: colors().base }}
        >
          <Keys input={input} enabled={term.ready()} />
        </InputAccessoryView>
      </If>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 }}>
        <Input
          testID="command"
          placeholder={tr('Type a command')}
          autoCorrect={false}
          autoCapitalize="none"
          submitBehavior="submit"
          ios={{ inputAccessoryViewID: 'terminal-keys' }}
          value={draft()}
          onChange={(e) => {
            edit(e.value)
            copied.set(false)
          }}
          onSubmit={enter}
          style={{
            flex: 1,
            height: 46,
            fontSize: 16,
            paddingHorizontal: 12,
            borderRadius: 12,
            backgroundColor: colors().raised,
            color: colors().ink
          }}
        />
        <Tool
          id="enter"
          glyph="ArrowUp"
          label="Enter"
          primary
          disabled={!term.ready()}
          onPress={enter}
        />
      </View>
    </>
  )
}
