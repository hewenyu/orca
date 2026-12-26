import { tr } from '../i18n/language'
import { AgentMark } from '../ui/AgentMark'
import { elevation } from '../ui/surfaces'
import { ContextRing } from './ContextRing'
import { agentChatPermissionModes } from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import { agentChatPermissionModeCopy } from '../../shared/agent-session/options/permissions/structured-agent-session-permission-option'
import { completion } from './completion'
import { Suggestions } from './Suggestions'
import { DraftPreview } from './DraftPreview'
import { messageSizeNotice } from './messageLimits'
import { FileChips } from './FileChips'
/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { effect, View, signal, computed, token, type JSX, type InputRef } from 'nsh'
import { Input, Button } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import { ChatAppearance } from './appearance'
import { Icon, Label, Tool, Hint, LabelMetrics } from '../ui/controls'
import type { ChatProps } from './session'

export function Composer(props: ChatProps & { children: JSX.Element }) {
  const { chat } = props
  const face = ChatAppearance()
  const prose = computed(() => face().prose)
  const { app, menu } = chat
  const current = () => menu.options()?.current
  const height = signal(40)
  let input: InputRef | undefined
  effect(() => {
    if (chat.history.focus()) {
      input?.focus()
    }
  })
  const list = completion(chat, () => input)
  const canSteer = () =>
    chat.working() && menu.options()?.steering === 'inject' && !chat.text().trim().startsWith('/')
  const steer = () => canSteer() && !app.settings.checked('nativeChatQueueFollowUps', true)
  const submit = () => {
    if (chat.text().trim() === '/model' && !chat.files().length) {
      chat.update('')
      models()
      return
    }
    app.run(chat.send(steer()))
  }
  const popup = (items: MenuItem[]) => app.run(Menu.popup(items))
  function models() {
    const items: MenuItem[] = menu.models().map((row) => ({
      label: row.label,
      checked: current()?.model === row.id,
      onSelect: () => app.run(menu.change('model', row.id))
    }))
    if (items.length) {
      items.push({ type: 'separator' })
    }
    items.push({
      label: menu.loading() ? tr('Checking models…') : tr('Refresh models'),
      disabled: menu.loading(),
      onSelect: () => app.run(menu.inspect(true))
    })
    popup(items)
  }
  const effort = () =>
    menu.efforts().find((row) => row.value === current()?.effort)?.label ??
    current()?.effort ??
    'Thinking'
  const plan = () => current()?.interactionMode === 'plan'
  function permission() {
    const items: MenuItem[] = []
    const selected = current()?.permissionMode
    if (selected) {
      for (const mode of agentChatPermissionModes(chat.agent)?.modes ?? []) {
        const { label, description } = agentChatPermissionModeCopy(chat.agent, mode)
        items.push({
          label,
          checked: selected === mode,
          disabled: menu.pending(),
          onSelect: () => {
            if (mode === selected) {
              return
            }
            const run = async () => {
              if (!chat.ready() || current()?.permissionMode !== selected) {
                throw new Error(
                  tr('The permission settings changed. Check them before trying again.')
                )
              }
              await menu.change('permissionMode', mode)
            }
            if (mode === 'ask') {
              app.run(run())
            } else {
              app.open({
                kind: 'confirm',
                title: tr('{{action}} for {{name}}?', { action: label, name: chat.name }),
                description,
                action: label,
                run
              })
            }
          }
        })
      }
      items.push({ type: 'separator' })
    }
    if (current()?.interactionMode) {
      items.push(
        ...['default', 'plan'].map((mode) => ({
          label: mode === 'plan' ? tr('Plan') : tr('Build'),
          checked: current()?.interactionMode === mode,
          onSelect: () => app.run(menu.change('interactionMode', mode))
        }))
      )
    }
    items.push(
      { type: 'separator' },
      {
        label: tr('Sign in to {{name}} locally', { name: chat.name }),
        disabled: menu.cli() === 'missing',
        onSelect: () => app.run(chat.signIn())
      }
    )
    popup(items)
  }
  return (
    <View style={{ gap: 6 }}>
      {props.children}
      <LabelMetrics.Provider value={prose}>
        <Suggestions list={list} />
      </LabelMetrics.Provider>
      <View
        onFileDrop={(e) => app.run(Promise.resolve().then(() => chat.uploads.reference(e.uris)))}
        style={{
          paddingHorizontal: 11,
          paddingTop: 9,
          paddingBottom: 7,
          gap: 5,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: face().composerBorder,
          backgroundColor: face().composer,
          boxShadow: elevation.embedded
        }}
      >
        <FileChips chat={chat} />
        <If when={chat.overLimit()}>
          <View testID="chat-message-limit" style={{ paddingBottom: 4 }}>
            <Label ink="destructive" size={12}>
              {messageSizeNotice()}
            </Label>
          </View>
        </If>
        <If when={app.prefs.device.flag('chatMarkdown') && !list.composing()}>
          <DraftPreview value={chat.text()} />
        </If>
        <If when={list.suggestion()}>
          {(prompt) => (
            <Button
              testID="chat-prompt-suggestion"
              class="flex-row items-center"
              onPress={list.takeSuggestion}
              style={{ gap: 7, padding: 6, borderRadius: 6 }}
              hoverStyle={{ backgroundColor: token('hover') }}
            >
              <Icon name="Sparkles" size={13} />
              <Label size={12} lines={2} grow ink="muted-foreground">
                {prompt().text}
              </Label>
              <Label size={11} ink="muted-foreground">
                {tr('Tab')}
              </Label>
            </Button>
          )}
        </If>
        <Input
          ref={(node) => {
            input = node
          }}
          autoFocus={app.dock.group() === chat.group}
          testID="chat-input"
          autoCorrect={app.prefs.device.flag('chatSpelling')}
          multiline
          submitBehavior="submit"
          placeholder={tr('Ask anything, @ to mention files, / for commands')}
          value={chat.text()}
          onContentSizeChange={(e) =>
            height.set(Math.min(170, Math.max(40, Math.ceil(e.size.height))))
          }
          onChange={(e) => list.edit(e.value)}
          onSelectionChange={(e) => list.select(e.start, e.end)}
          onCompositionChange={(e) => list.composing.set(e.composing)}
          onFocus={() => list.focus.set(true)}
          onBlur={() => list.focus.set(false)}
          onPaste={(e) => {
            if (e.files.length) {
              app.run(chat.uploads.attach(e.files))
            } else if (e.uris.length) {
              app.run(Promise.resolve().then(() => chat.uploads.reference(e.uris)))
            }
          }}
          onSubmit={() => {
            if (!list.composing() && !list.accept()) {
              submit()
            }
          }}
          style={{
            ...face().prose,
            backgroundColor: face().composer,
            placeholderColor: face().muted,
            height: Math.max(height(), face().prose.lineHeight * 2),
            minWidth: 0
          }}
        />
        <View class="flex-row items-center" style={{ gap: 5, minHeight: 32, flexWrap: 'wrap' }}>
          <Tool
            name="Plus"
            label={tr('Attach files')}
            testID="chat-add"
            disabled={chat.uploads.uploading() || chat.sending()}
            onPress={() =>
              popup([
                { label: tr('Add files…'), onSelect: () => app.run(chat.uploads.pick()) },
                { label: tr('Add images…'), onSelect: () => app.run(chat.uploads.pick(true)) },
                {
                  label: tr('Mention a file'),
                  onSelect: () => {
                    input?.focus()
                    input?.insertText('@')
                  }
                }
              ])
            }
          />
          <Tool
            name="ShieldCheck"
            label={tr('Permissions and mode')}
            testID="chat-mode"
            active={plan()}
            onPress={permission}
          />
          <If when={plan()}>
            <Label size={12}>{tr('Plan')}</Label>
          </If>
          <View class="flex-1" />
          <ContextRing chat={chat} />
          <Button
            testID="chat-model"
            onPress={models}
            disabled={menu.pending()}
            class="flex-row items-center"
            style={{
              gap: 4,
              minHeight: 28,
              paddingHorizontal: 5,
              borderRadius: 6,
              maxWidth: '38%',
              flexShrink: 1,
              minWidth: 0
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
          >
            <AgentMark agent={chat.agent} size={16} color={face().prose.color} />
            <Label size={12}>{menu.model()?.label ?? current()?.model ?? 'Model'}</Label>
            <Icon name="ChevronDown" size={11} />
          </Button>
          <If when={menu.efforts().length > 0}>
            <Button
              testID="chat-effort"
              onPress={() =>
                popup(
                  menu.efforts().map((row) => ({
                    label: row.label,
                    checked: row.value === current()?.effort,
                    onSelect: () => app.run(menu.change('effort', row.value))
                  }))
                )
              }
              disabled={menu.pending()}
              class="flex-row items-center"
              style={{
                gap: 4,
                minHeight: 28,
                paddingHorizontal: 5,
                borderRadius: 6,
                maxWidth: '30%',
                flexShrink: 1,
                minWidth: 0
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
            >
              <Label size={12}>{effort()}</Label>
              <Icon name="ChevronDown" size={11} />
            </Button>
          </If>
          <If when={chat.working()}>
            <Tool
              name="Square"
              label={chat.stream.stopping() ? tr('Stopping…') : tr('Stop turn')}
              disabled={chat.stream.stopping()}
              testID="chat-stop"
              onPress={() => app.run(chat.stream.stop())}
            />
          </If>
          <If when={chat.canSend() && canSteer()}>
            <Tool
              name="ArrowUpRight"
              testID={steer() ? 'chat-enqueue' : 'chat-steer'}
              label={steer() ? tr('Queue follow-up') : tr('Steer now')}
              onPress={() => app.run(chat.send(!steer()))}
            />
          </If>
          <If when={!chat.working() || chat.text().trim() || chat.files().length}>
            <Button
              testID="chat-send"
              tooltip={
                <Hint
                  text={tr(steer() ? 'Steer now' : chat.working() ? 'Queue follow-up' : 'Send')}
                />
              }
              disabled={!chat.canSend()}
              onPress={submit}
              style={{
                width: Math.max(32, face().prose.fontSize + 9),
                minHeight: Math.max(32, face().prose.fontSize + 9),
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 16,
                backgroundColor: token(chat.canSend() ? 'primary' : 'border')
              }}
            >
              <Icon
                name="ArrowUp"
                ink={chat.canSend() ? 'primary-foreground' : 'muted-foreground'}
                size={17}
              />
            </Button>
          </If>
        </View>
      </View>
    </View>
  )
}
