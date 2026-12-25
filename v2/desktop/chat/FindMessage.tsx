import { View, computed, effect, signal, keymap, cleanup, untracked, type ListRef } from 'nsh'
import { currentWindow } from 'nsh/desktop'
import { Input } from 'nsh/base'
import { inputStyle } from '../shortcuts/Binding'
import { bind } from '../shortcuts/dispatch'
import { switchConversation } from '../shortcuts/terminal'
import { Label, Tool } from '../ui/controls'
import { tr } from '../i18n/language'
import type { ChatProps } from './session'
import { conversationGroups } from './activity'
import { prose } from './blocks'

export function messageSearch({ chat }: ChatProps) {
  const { app, group } = chat
  const visible = signal(false)
  const groups = computed(() => {
    const { conversation, byId } = chat.rows.contents()
    const active = chat.failure()
    const rows =
      active &&
      !active.fact.detail &&
      chat.needsAccess() &&
      active.fact.kind === chat.setup() &&
      !visible()
        ? conversation.filter((row) => chat.rows.index().get(row.id)?.sequence !== active.sequence)
        : conversation
    return conversationGroups(rows, byId, visible(), chat.working())
  })
  let list: ListRef | undefined
  const active = () =>
    app.dock.group() === group && app.dock.tab(group)?.entityId === chat.sessionId && !app.surface()
  const window = currentWindow()
  const focused = signal(window.state()?.focused ?? true)
  cleanup(window.on('focusChange', (event) => focused.set(event.focused)))
  const marker = signal('')
  const { read } = app.drafts
  let following = true
  let here = false
  let pending = -1
  function leave() {
    if (here) {
      const epoch = chat.state().epoch
      if (epoch) {
        read.leave(chat.sessionId, epoch, chat.rows.contents().conversation, following)
      }
      here = false
      pending = -1
    }
  }
  cleanup(leave)
  const scrollMarker = () => {
    if (pending >= 0 && list && here) {
      list.scrollToIndex({
        index: Math.max(
          0,
          groups().findLastIndex((group) => group.start <= pending)
        ),
        animated: false,
        viewPosition: 0
      })
      pending = -1
    }
  }
  effect(() => {
    if (!app.prefs.device.flag('chatNewMessages')) {
      read.discard(chat.sessionId)
      marker.set('')
      here = false
      pending = -1
      return
    }
    if (!focused() || !active() || app.section() !== 'workspaces') {
      untracked(leave)
      return
    }
    const epoch = chat.state().epoch
    if (!here && chat.ready() && epoch) {
      const next = read.enter(chat.sessionId, epoch, chat.rows.contents().conversation)
      here = true
      marker.set(next?.id ?? '')
      pending = next?.following ? next.index : -1
      if (pending >= 0) {
        queueMicrotask(scrollMarker)
      }
    }
  })
  let sequence = 0
  effect(() => {
    const sent = chat.receipt.sent()
    if (sent !== sequence) {
      sequence = sent
      marker.set('')
      if (active() && app.prefs.device.flag('chatScrollToEnd')) {
        list?.scrollToEnd({ animated: false })
      }
    }
  })
  function close() {
    visible.set(false)
  }
  function open() {
    visible.set(true)
  }
  effect(() => {
    if (active()) {
      return bind(app, {
        'chat.find': open,
        'terminal.toggleNativeChat': () => switchConversation(app, group)
      })
    }
  })
  return {
    visible,
    groups,
    marker,
    viewport: (items: { index: number }[]) => {
      if (here && items.length) {
        const end = groups().length - 1
        following = items.some((item) => item.index === end)
      }
    },
    open,
    active,
    close,
    scroll: (index: number) => list?.scrollToIndex({ index, viewPosition: 0.4 }),
    ref: (node: ListRef) => {
      list = node
      queueMicrotask(scrollMarker)
    }
  }
}
export function FindMessage(props: ChatProps & { search: ReturnType<typeof messageSearch> }) {
  const { chat, search } = props
  const query = signal('')
  const cursor = signal(0)
  const texts = computed(() =>
    chat.rows.contents().conversation.map((item) => prose(item).toLowerCase())
  )
  const matches = computed(() => {
    const needle = query().trim().toLowerCase()
    return needle ? texts().flatMap((text, i) => (text.includes(needle) ? [i] : [])) : []
  })
  const position = () => (matches().length ? Math.min(cursor(), matches().length - 1) : 0)
  function move(step: number) {
    const count = matches().length
    if (count) {
      cursor.set((position() + step + count) % count)
    }
  }
  effect(() => {
    const item = matches()[position()]
    if (item !== undefined) {
      search.scroll(item)
    }
  })
  effect(() => {
    if (search.active()) {
      return keymap.bind(
        { 'shift+enter': () => move(-1), escape: search.close },
        { when: 'always' }
      )
    }
  })
  return (
    <View class="flex-row items-center gap-2" style={{ paddingHorizontal: 15, paddingVertical: 6 }}>
      <Input
        testID="chat-query"
        autoFocus
        placeholder={tr('Find in chat')}
        style={inputStyle()}
        value={query()}
        onChange={(e) => {
          query.set(e.value)
          cursor.set(0)
        }}
        onSubmit={() => move(1)}
      />
      <Label
        size={12}
        ink="muted-foreground"
      >{`${matches().length ? position() + 1 : 0}/${matches().length}`}</Label>
      <Tool
        name="ArrowUp"
        label={tr('Previous match')}
        disabled={!matches().length}
        onPress={() => move(-1)}
      />
      <Tool
        name="ArrowDown"
        label={tr('Next match')}
        disabled={!matches().length}
        onPress={() => move(1)}
      />
      <Tool testID="close-chat-find" name="X" label={tr('Close')} onPress={search.close} />
    </View>
  )
}
