/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Text, View, token, windowSize } from 'nsh'
import { Button } from 'nsh/base'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Geist, Icon, Label } from '../ui/controls'
import { AgentMark } from '../ui/AgentMark'
import { uiScale } from './device'

function demoReply() {
  return tr(
    'Login starts in {{file}}: the browser posts to /login, the server checks the password and creates a session, then redirects you to the app. Here’s the flow:',
    { file: 'auth.ts' }
  )
}
function Sample(props: {
  text: string
  lines?: number
  muted?: boolean
  mono?: boolean
  bold?: boolean
  grow?: boolean
}) {
  return (
    <Text
      style={{
        fontFamily: props.mono ? 'Monospace' : Geist,
        fontSize: 10.5,
        lineHeight: 14,
        fontWeight: props.bold ? 600 : 400,
        color: token(props.muted ? 'muted-foreground' : 'foreground'),
        numberOfLines: props.lines ?? 1,
        minWidth: 0,
        flexShrink: 1,
        flexGrow: props.grow ? 1 : 0
      }}
    >
      {props.text}
    </Text>
  )
}
function ChatExample() {
  const steps = ['Browser', '/login', 'Session', 'App']
  return (
    <View class="flex-1" style={{ padding: 9, gap: 7 }}>
      <View
        style={{
          alignSelf: 'flex-end',
          marginTop: 8,
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: 12,
          backgroundColor: token('muted')
        }}
      >
        <Sample text={tr('Map out how login works')} />
      </View>
      <View class="flex-row items-center" style={{ gap: 5 }}>
        <Icon name="Eye" size={10} />
        <Sample text={tr('Read')} muted />
        <Sample text="auth.ts" />
      </View>
      <Sample text={demoReply()} lines={4} />
      <View class="flex-row items-center" style={{ gap: 3, marginVertical: 6 }}>
        <Each of={steps} key={(part) => part}>
          {(step, index) => (
            <>
              <If when={index() > 0}>
                <Icon name="ArrowRight" size={10} ink="focus" />
              </If>
              <View
                class="flex-1 items-center"
                style={{
                  paddingVertical: 6,
                  borderWidth: 1,
                  borderColor: token('focus'),
                  borderRadius: 6,
                  backgroundColor: token('panel')
                }}
              >
                <Sample text={tr(step())} />
              </View>
            </>
          )}
        </Each>
      </View>
      <View class="flex-1" />
      <View
        style={{
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 9,
          paddingHorizontal: 7,
          paddingVertical: 5,
          gap: 4
        }}
      >
        <Sample muted text={tr('Ask anything, @ to mention files, / for commands')} />
        <View class="flex-row items-center" style={{ gap: 6 }}>
          <Icon name="Plus" size={11} />
          <Sample text={tr('Ask for approval')} muted grow />
          <Sample text="Opus" muted />
          <Icon name="ArrowUp" size={11} />
        </View>
      </View>
    </View>
  )
}

function TerminalExample() {
  return (
    <View class="flex-1" style={{ padding: 12, gap: 5 }}>
      <View class="flex-row items-center" style={{ gap: 8, marginBottom: 8 }}>
        <AgentMark agent="claude" size={23} />
        <View class="flex-1">
          <Sample text="Claude Code" bold mono />
          <Sample text="Opus · ~/projects/acme-web" mono muted />
        </View>
      </View>
      <Sample text={`› ${tr('Map out how login works')}`} mono muted />
      <View class="flex-row items-center" style={{ gap: 4 }}>
        <View
          style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: token('positive') }}
        />
        <Sample text={tr('Read')} bold mono />
        <Sample text="(src/auth.ts)" mono />
      </View>
      <Sample text={`  └ ${tr('{{count}} lines', { count: 84 })}`} mono muted />
      <Sample text={`● ${demoReply()}`} lines={4} mono />
      <View class="flex-1" />
      <View
        style={{
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: token('border'),
          paddingVertical: 3
        }}
      >
        <Sample text="❯ ▌" mono />
      </View>
    </View>
  )
}

function Preview(props: { chat: boolean }) {
  return (
    <View style={{ padding: 12, borderRadius: 10, backgroundColor: token('panel') }}>
      <View
        style={{
          backgroundColor: token('background'),
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 10,
          height: 268,
          overflow: 'hidden'
        }}
      >
        <View
          class="flex-row items-center"
          style={{
            borderBottomWidth: 1,
            borderColor: token('border'),
            gap: 10,
            paddingHorizontal: 6,
            height: 28
          }}
        >
          <View
            class="flex-row items-center"
            style={{
              gap: 5,
              backgroundColor: token('tab-selected'),
              borderRadius: 7,
              paddingHorizontal: 10,
              paddingVertical: 4
            }}
          >
            <AgentMark agent="claude" size={12} />
            <Sample text={props.chat ? tr('Explain login') : 'Claude'} />
            <Icon name="X" size={9} />
          </View>
          <Icon name="Plus" size={10} />
        </View>
        <If when={props.chat} else={<TerminalExample />}>
          <ChatExample />
        </If>
      </View>
    </View>
  )
}

export function DefaultSurface(props: ShellProps) {
  const { app } = props
  const store = app.settings
  const stack = () => windowSize().width < 1030 || uiScale() > 1.25
  return (
    <View style={{ gap: 13 }}>
      <View style={{ gap: 5 }}>
        <Label size={15} weight={600}>
          {tr('Open agents as')}
        </Label>
        <Label size={13} ink="muted-foreground" lines={2}>
          {tr('The default for agents on this computer.')}
        </Label>
      </View>
      <View
        style={{
          borderRadius: 16,
          borderWidth: 1,
          borderColor: token('border'),
          paddingHorizontal: 20,
          paddingVertical: 15,
          gap: 10
        }}
      >
        <View style={{ flexDirection: stack() ? 'column' : 'row', gap: 14 }}>
          <Each of={['chat', 'terminal']} key={(mode) => mode}>
            {(mode) => {
              const active = () => store.text('agentDefaultSurface', 'terminal') === mode()
              const chat = () => mode() === 'chat'
              return (
                <Button
                  testID={`agent-surface-${mode()}`}
                  style={{
                    minWidth: 0,
                    flex: stack() ? undefined : 1,
                    gap: 9,
                    padding: 10,
                    borderWidth: active() ? 2 : 1,
                    borderColor: token(active() ? 'foreground' : 'border'),
                    borderRadius: 14,
                    backgroundColor: token('card')
                  }}
                  hoverStyle={{ backgroundColor: token('hover') }}
                  disabled={store.saving('agentDefaultSurface')}
                  onPress={() => store.set('agentDefaultSurface', mode())}
                >
                  <Preview chat={chat()} />
                  <View
                    class="flex-row"
                    style={{ gap: 8, paddingHorizontal: 5, paddingBottom: 5, marginTop: 4 }}
                  >
                    <View
                      class="items-center justify-center"
                      style={{
                        width: 18,
                        height: 18,
                        borderWidth: 1,
                        borderColor: token(active() ? 'foreground' : 'border'),
                        backgroundColor: token(active() ? 'foreground' : 'card'),
                        borderRadius: 9
                      }}
                    >
                      <If when={active()}>
                        <Icon name="Check" ink="background" size={12} />
                      </If>
                    </View>
                    <View class="flex-1" style={{ gap: 4 }}>
                      <Label size={14} weight={600}>
                        {tr(chat() ? 'Chat' : 'Terminal')}
                      </Label>
                      <Label ink="muted-foreground" lines={4}>
                        {tr(
                          chat() ? 'Rich messages, visuals and images.' : 'Each agent’s own CLI.'
                        )}
                      </Label>
                    </View>
                  </View>
                </Button>
              )
            }}
          </Each>
        </View>
        <Button
          testID="choose-per-agent"
          class="flex-row items-center"
          style={{ alignSelf: 'flex-end', paddingVertical: 4, gap: 5 }}
          onPress={() => app.route.go('chat')}
        >
          <Label weight={500}>{tr('Choose per agent')}</Label>
          <Icon name="ChevronRight" size={13} />
        </Button>
      </View>
    </View>
  )
}
