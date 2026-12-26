/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { age, tr } from '../i18n/language'
import { View, Scroll, signal, token, cleanup } from 'nsh'
import { Button } from 'nsh/base'
import type { ShellProps } from '../shell/desktop'
import { errorText, record } from '../shell/catalog'
import { Action, Icon, Label, Tool } from '../ui/controls'
import { agentNames } from '../workspaces/agents'
import { actions, canResume, handoff, resume } from './actions'
import type { History } from './history'
import { readMatch, sessions, type Row, type Session } from './records'

type Props = ShellProps & { row: Row; h: History; index: number }
function Related(props: ShellProps & { session: Session }) {
  const children = signal<Session[]>()
  const error = signal('')
  const pending = signal(false)
  const controller = new AbortController()
  cleanup(() => controller.abort())
  async function load() {
    pending.set(true)
    error.set('')
    try {
      const reply = await props.app.client.call(
        'aiVault.listSubagentSessions',
        { agent: props.session.agent, parentFilePath: props.session.filePath },
        60000,
        controller.signal
      )
      if (controller.signal.aborted) {
        return
      }
      if (!record(reply) || !Array.isArray(reply.sessions)) {
        throw new Error(tr('Could not list subagent sessions.'))
      }
      children.set(sessions(reply.sessions, []))
    } catch (reason) {
      if (!controller.signal.aborted) {
        error.set(errorText(reason))
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.set(false)
      }
    }
  }
  return (
    <View style={{ gap: 6 }}>
      <Action
        label={
          pending()
            ? tr('Loading…')
            : tr('Subagents · {{count}}', { count: props.session.subagentTranscriptCount })
        }
        disabled={pending()}
        onPress={() => {
          if (children()) {
            children.set(undefined)
          } else {
            void load()
          }
        }}
      />
      <If when={error()}>
        <Label lines={3} size={12} ink="destructive">
          {error()}
        </Label>
      </If>
      <If when={children() && !children()?.length}>
        <Label size={12}>{tr('No subagents found')}</Label>
      </If>
      <Each of={children() ?? []}>
        {(child) => (
          <View style={{ gap: 4, padding: 7, borderLeftWidth: 2, borderColor: token('border') }}>
            <Label size={12} weight={500}>
              {child().subagent?.agentType || child().title || tr('Untitled session')}
            </Label>
            <Label size={12} lines={5} ink="muted-foreground">
              {child().lastUserPrompt || child().title || tr('Untitled session')}
            </Label>
          </View>
        )}
      </Each>
    </View>
  )
}
function Preview(props: Props) {
  const { app } = props
  const loaded = signal<Session>()
  const loading = signal(false)
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const item = () => props.row.session ?? loaded()
  const row = () => ({
    ...props.row,
    session: item(),
    structured: item()?.structuredSession ?? props.row.structured
  })
  async function inspect() {
    if (loading()) {
      return
    }
    loading.set(true)
    try {
      const value = await readMatch(app.client, props.row, controller.signal)
      if (!controller.signal.aborted) {
        loaded.set(value)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        app.toast(errorText(error))
      }
    } finally {
      if (!controller.signal.aborted) {
        loading.set(false)
      }
    }
  }
  return (
    <View
      testID={`vault-preview-${props.index}`}
      style={{ paddingHorizontal: 14, paddingVertical: 10, gap: 7 }}
    >
      <Label size={11} ink="muted-foreground" lines={3}>
        {props.row.cwd || tr('No working directory')}
      </Label>
      <View class="flex-row items-center" style={{ gap: 6 }}>
        <If when={props.row.branch}>
          <Icon name="GitBranch" size={12} />
          <Label size={11} grow>
            {props.row.branch ?? ''}
          </Label>
        </If>
        <Label size={11} ink="muted-foreground">
          {tr('{{count}} messages', { count: props.row.messages })}
        </Label>
      </View>
      <If
        when={item()}
        else={
          <View style={{ gap: 6 }}>
            <Label lines={10} size={12}>
              {props.row.excerpt}
            </Label>
            <If when={props.row.lookupPath}>
              <Action
                testID="vault-load-match"
                label={loading() ? tr('Loading…') : tr('Load transcript')}
                disabled={loading()}
                onPress={() => void inspect()}
              />
            </If>
          </View>
        }
      >
        {(session) => (
          <View style={{ gap: 6 }}>
            <If when={session().legacyJournal}>
              <Label size={12} weight={500}>
                {tr('Node history · read only')}
              </Label>
            </If>
            <If when={session().model}>
              <Label size={11} ink="muted-foreground">
                {session().model ?? ''} ·{' '}
                {tr('{{count}} tokens', { count: session().totalTokens || 0 })}
              </Label>
            </If>
            <If when={session().previewMessages.length}>
              <Scroll style={{ maxHeight: 290 }}>
                <Each of={session().previewMessages}>
                  {(message) => (
                    <View style={{ gap: 4, paddingVertical: 7 }}>
                      <Label size={11} weight={600}>
                        {message().role === 'user'
                          ? tr('You')
                          : message().role === 'assistant'
                            ? agentNames[session().agent]
                            : message().role}
                      </Label>
                      <Label size={12} lines={40}>
                        {message().text}
                      </Label>
                    </View>
                  )}
                </Each>
              </Scroll>
            </If>
            <If when={session().previewMessagesTruncated}>
              <Label size={11} ink="muted-foreground">
                {tr('Partial transcript')}
              </Label>
            </If>
            <If when={session().agent === 'claude' && session().subagentTranscriptCount > 0}>
              <Related app={app} session={session()} />
            </If>
          </View>
        )}
      </If>
      <View class="flex-row items-center" style={{ gap: 7 }}>
        <If when={item()?.legacyJournal ? item() : undefined}>
          {(archive) => (
            <Action
              primary
              label={tr('Prepare handoff…')}
              testID={`vault-handoff-${props.index}`}
              onPress={() => app.run(handoff(app, archive(), false))}
            />
          )}
        </If>
        <If when={canResume(row())}>
          <Action
            primary
            label={row().structured ? tr('Open chat') : tr('Resume…')}
            testID={`vault-resume-${props.index}`}
            onPress={() => resume(app, row())}
          />
        </If>
        <View class="flex-1" />
        <Tool
          name="Ellipsis"
          label={tr('Session actions')}
          testID={`vault-actions-${props.index}`}
          onPress={() => actions(app, props.h, row())}
        />
      </View>
    </View>
  )
}
export function Entry(props: Props) {
  const { app, h } = props
  const open = () => h.selected() === props.row.key
  return (
    <View style={{ borderBottomWidth: 1, borderColor: token('border') }}>
      <Button
        testID={`vault-session-${props.index}`}
        style={{
          paddingHorizontal: 13,
          paddingVertical: 10,
          gap: 5,
          backgroundColor: open() ? token('selected') : 'transparent'
        }}
        hoverStyle={{ backgroundColor: token('hover') }}
        onPress={() => h.selected.set(open() ? '' : props.row.key)}
        onContextMenu={() => actions(app, h, props.row)}
      >
        <View class="flex-row items-center" style={{ gap: 6 }}>
          <Icon
            name={
              props.row.structured || props.row.session?.legacyJournal
                ? 'MessageSquare'
                : 'SquareTerminal'
            }
            size={13}
          />
          <Label size={11} ink="muted-foreground" grow>
            {agentNames[props.row.agent]}
          </Label>
          <Label size={11} ink="subtle">
            {age(props.row.time, app.clock())}
          </Label>
          <Icon size={11} name={open() ? 'ChevronDown' : 'ChevronRight'} />
        </View>
        <Label weight={500} size={13} lines={2}>
          {props.row.title || tr('Untitled session')}
        </Label>
        <If
          when={props.row.excerpt && (props.row.excerpt !== props.row.title || props.row.evidence)}
        >
          <Label size={12} ink="muted-foreground" lines={3}>
            {props.row.excerpt}
          </Label>
        </If>
      </Button>
      <If when={open()}>
        <Preview app={app} row={props.row} index={props.index} h={h} />
      </If>
    </View>
  )
}
