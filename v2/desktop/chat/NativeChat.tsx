/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { ChatAppearance, chatAppearance } from './appearance'
import { FindMessage, messageSearch } from './FindMessage'
import { WorkerDock } from './workers/WorkerDock'
import { WorkerBanner } from '../console/WorkerBanner'
import { WorkerApprovals } from './workers/WorkerApprovals'
import { Prompts } from './Prompts'
import { TranscriptGroup } from './TranscriptGroup'
import { offersTerminalFork, startTerminalFork } from './terminal-fork'
import { AgentsDrawer } from './AgentsDrawer'
import { TurnActivity } from './TurnActivity'
import { View, List, token, computed } from 'nsh'
import { AgentMark } from '../ui/AgentMark'
import { LabelMetrics, Label, Icon, Action, Tool } from '../ui/controls'
import { createChat, type SessionProps, type ChatProps } from './session'
import { Queue } from './QueueSection'
import { Composer } from './Composer'

function Welcome(props: ChatProps) {
  const { chat } = props
  return (
    <View
      testID="chat-start"
      class="flex-1 justify-center items-center"
      style={{ gap: 11, paddingHorizontal: 15 }}
    >
      <View
        class="items-center justify-center bg-muted"
        style={{ width: 48, height: 48, borderRadius: 24 }}
      >
        <AgentMark agent={chat.agent} size={24} />
      </View>
      <Label weight={500}>{tr('Start a chat with {{name}}', { name: chat.name })}</Label>
      <Label ink="muted-foreground" lines={2}>
        {tr('Ask {{name}} to inspect code, explain output, or make a change.', { name: chat.name })}
      </Label>
    </View>
  )
}
function Notice(props: ChatProps) {
  const { chat } = props
  const { app, menu } = chat
  const missing = () => chat.setup() === 'cliMissing' || chat.setup() === 'agentCommandNotRunnable'
  return (
    <If when={chat.needsAccess()}>
      <View
        class="flex-row items-center"
        testID="chat-access"
        style={{
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 8,
          paddingHorizontal: 9,
          paddingVertical: 5,
          gap: 7
        }}
      >
        <Icon name="Info" ink="notice" />
        <Label size={12} grow lines={0}>
          {missing()
            ? tr('Install {{name}} locally and refresh to start chatting.', { name: chat.name })
            : tr(
                "{{name}} isn't signed in. Run {{command}} in a local terminal, then check access.",
                {
                  name: chat.name,
                  command: chat.loginCommand
                }
              )}
        </Label>
        <If when={!missing()}>
          <Action
            testID="chat-login"
            label={tr('Sign in')}
            onPress={() => app.run(chat.signIn())}
          />
        </If>
        <Tool
          name="RefreshCw"
          label={tr('Check access')}
          disabled={menu.loading()}
          onPress={() => app.run(chat.recheck())}
        />
        <Tool name="X" label={tr('Dismiss')} onPress={() => chat.dismissed.set(true)} />
      </View>
    </If>
  )
}
export function NativeChat(props: SessionProps) {
  const chat = createChat(props)
  const search = messageSearch({ chat })
  const { app, state, stream } = chat
  const rows = search.groups
  const tree = app.catalog.active()
  const look = chatAppearance(app)
  const prose = computed(() => look().prose)
  const metrics = computed(() => ({ ...look().prose, colors: look().colors }))
  return (
    <ChatAppearance.Provider value={look}>
      <LabelMetrics.Provider value={metrics}>
        <View
          testID={`chat-${chat.agent}`}
          class="flex-1 min-h-0"
          style={{ backgroundColor: look().background }}
        >
          <WorkerBanner app={app} subject={{ sessionId: chat.sessionId }} />
          <View
            class="flex-row items-center justify-end"
            style={{ minHeight: 26, paddingHorizontal: 5, gap: 2 }}
          >
            <If when={state().hasOlder}>
              <Action
                label={stream.loading() ? tr('Loading…') : tr('Load older messages')}
                disabled={stream.loading()}
                onPress={() => app.run(stream.older())}
              />
            </If>
            <View class="flex-1" />
            <If when={offersTerminalFork(chat)}>
              <Tool
                name="SquareTerminal"
                testID="chat-terminal-fork"
                label={tr('Continue in terminal')}
                disabled={!chat.ready() || chat.working() || chat.sending()}
                onPress={() => startTerminalFork(chat)}
              />
            </If>
            <Tool
              name="Search"
              testID="find-chat"
              label={tr('Find in chat')}
              onPress={search.open}
            />
            <If when={chat.turns.agents().size}>
              <Tool
                name="Users"
                testID="chat-agents"
                label={tr('{{count}} agents', { count: chat.turns.agents().size })}
                onPress={() => chat.turns.drawer.set('')}
              />
            </If>
            <If when={chat.rows.sidePoint()}>
              <Tool
                name="GitFork"
                testID="chat-side"
                label={tr('Open side chat')}
                onPress={() => app.run(chat.history.side())}
              />
            </If>
            <Tool
              name="MessageSquare"
              size={13}
              label={tr('New chat')}
              onPress={() => app.open({ kind: 'omnibox', group: chat.group })}
            />
            <Tool
              name="Columns2"
              size={13}
              label={tr('Split right')}
              onPress={() => app.run(app.dock.emptyGroup(chat.group, 'right'))}
            />
            <Tool
              name="Settings"
              size={13}
              testID="chat-settings"
              label={tr('Chat settings')}
              onPress={() => app.showSettings('chat')}
            />
          </View>
          <If when={search.visible()}>
            <FindMessage chat={chat} search={search} />
          </If>
          <If
            when={rows().length > 0 || chat.prompts.pending().length > 0}
            else={<Welcome chat={chat} />}
          >
            <List
              ref={search.ref}
              each={rows()}
              style={{
                flex: 1,
                minHeight: 0,
                width: '100%',
                maxWidth: look().width,
                alignSelf: 'center'
              }}
              initialScrollAtEnd
              maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 60 }}
              onLoadMoreAtStart={() => app.run(stream.older())}
              onViewableItemsChange={(event) => search.viewport(event.viewableItems)}
              keyExtractor={(item) => item.id}
            >
              {(item) => (
                <View>
                  <If
                    when={
                      search.marker() && item().messages.some((row) => row.id === search.marker())
                    }
                  >
                    <View
                      testID="chat-new"
                      class="flex-row items-center"
                      style={{ paddingVertical: 8, paddingHorizontal: 18, gap: 8 }}
                    >
                      <View style={{ flex: 1, height: 1, backgroundColor: token('focus') }} />
                      <Label ink="focus" weight={500} size={12}>
                        {tr('New messages')}
                      </Label>
                      <View style={{ flex: 1, height: 1, backgroundColor: token('focus') }} />
                    </View>
                  </If>
                  <TranscriptGroup chat={chat} group={item()} />
                </View>
              )}
            </List>
          </If>
          <View
            style={{
              paddingHorizontal: 18,
              paddingBottom: 9,
              gap: 6,
              width: '100%',
              maxWidth: look().width,
              alignSelf: 'center'
            }}
          >
            <If when={state().error}>
              <Label size={12} lines={3} ink="destructive">
                {state().error}
              </Label>
            </If>
            <If when={chat.working()}>
              <TurnActivity chat={chat} />
            </If>

            <If when={chat.reset.pending()}>
              {(pending) => (
                <View class="flex-row items-center" testID="chat-rewind-pending" style={{ gap: 6 }}>
                  <Icon name="Info" ink="notice" />
                  <Label size={12} lines={4} grow>
                    {pending().uncertain
                      ? tr(
                          'Rewind unconfirmed. A copy is in the composer. Check the timeline and workspace before sending.'
                        )
                      : tr('Waiting for the updated conversation…')}
                  </Label>
                  <If when={pending().uncertain}>
                    <Action
                      label={tr('Reviewed')}
                      testID="rewind-reviewed"
                      disabled={state().status !== 'ready'}
                      onPress={chat.reset.reviewed}
                    />
                  </If>
                </View>
              )}
            </If>
            <If when={chat.receipt.uncertain()}>
              <View class="flex-row items-center" testID="chat-unconfirmed" style={{ gap: 6 }}>
                <Icon name="Info" ink="notice" />
                <Label size={12} grow lines={3}>
                  {tr('Delivery is unconfirmed. Check the timeline and queue before retrying.')}
                </Label>
                <Action
                  label={tr('Retry original')}
                  disabled={!chat.ready()}
                  onPress={chat.receipt.retry}
                />
                <Action label={tr('Discard copy')} onPress={chat.receipt.discard} />
              </View>
            </If>
            <LabelMetrics.Provider value={prose}>
              <WorkerDock chat={chat} />
            </LabelMetrics.Provider>
            <WorkerApprovals chat={chat} />
            <LabelMetrics.Provider value={prose}>
              <Prompts chat={chat} />
            </LabelMetrics.Provider>
            <If when={!chat.prompts.blocksSend()}>
              <Queue chat={chat} />
              <Composer chat={chat}>
                <Notice chat={chat} />
              </Composer>
            </If>
            <View
              class="flex-row items-center"
              style={{ minHeight: 19, paddingHorizontal: 10, gap: 6 }}
            >
              <Icon size={12} name="Server" />
              <Label ink="muted-foreground" size={11}>
                {tr('Local')}
              </Label>
              <If when={app.prefs.device.flag('chatLocation')}>
                <Icon size={12} name="Folder" />
                <Label ink="muted-foreground" size={11}>
                  {tree?.path.split('/').pop()}
                </Label>
                <If when={tree?.branch}>
                  <Icon size={12} name="GitBranch" />
                  <Label ink="muted-foreground" size={11}>
                    {tree?.branch.replace(/^refs\/heads\//, '')}
                  </Label>
                </If>
              </If>
            </View>
          </View>
          <AgentsDrawer chat={chat} />
        </View>
      </LabelMetrics.Provider>
    </ChatAppearance.Provider>
  )
}
