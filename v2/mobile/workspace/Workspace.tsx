/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, effect, Keyboard, View } from 'nsh'
import { tr } from '../../desktop/i18n/language'
import type { Scope, Screen, WorkRoute } from '../navigation'
import type { Context } from './resource'
import { Action, Body, Empty, Group, Label, Page, Row } from '../ui/controls'
import { stateText } from '../ui/Settings'
import { Directory, Preview } from './Files'
import { Chats, ChatScreen } from '../chat/Chat'
import { Terminals, Console } from './Terminal'
import { Changes } from './ChangeList'
import { Diff } from './Review'

function title(route: WorkRoute & Scope) {
  switch (route.name) {
    case 'workspace':
      return route.place.title
    case 'directory':
      return route.path.split('/').pop() || tr('Files')
    case 'preview':
    case 'diff':
      return route.path.split('/').pop() || route.path
    case 'chats':
      return tr('Chats')
    case 'chat':
      return route.tab.title
    case 'terminals':
      return tr('Terminals')
    case 'terminal':
      return route.title
    case 'changes':
      return tr('Changes')
  }
}

function content(ctx: Context, route: WorkRoute) {
  switch (route.name) {
    case 'workspace':
      return <Overview ctx={ctx} />
    case 'directory':
      return <Directory ctx={ctx} path={route.path} />
    case 'preview':
      return <Preview ctx={ctx} path={route.path} />
    case 'chats':
      return <Chats ctx={ctx} />
    case 'chat':
      return <ChatScreen ctx={ctx} tab={route.tab} />
    case 'terminals':
      return <Terminals ctx={ctx} />
    case 'terminal':
      return <Console ctx={ctx} handle={route.handle} />
    case 'changes':
      return <Changes ctx={ctx} />
    case 'diff':
      return <Diff ctx={ctx} path={route.path} staged={route.staged} />
  }
}

export function Workspace(props: Screen & { route: WorkRoute & Scope }) {
  const { phone, route } = props
  const { session, place } = route
  const obsolete = computed(() => {
    const current = session.places().find((item) => item.tree.id === place.tree.id)
    return (
      session.updated() &&
      (!current ||
        current.tree.instanceId !== place.tree.instanceId ||
        current.tree.path !== place.tree.path ||
        current.tree.repoId !== place.tree.repoId)
    )
  })
  const clients = computed(() => {
    const client = session.connection()
    return !obsolete() && client ? [client] : []
  })
  effect(() => {
    if (!clients().length && phone.stack.routes().at(-1) === route) {
      Keyboard.dismiss()
    }
  })
  return (
    <Page title={title(route)} back={phone.back}>
      <If
        when={clients().length}
        else={
          <Body>
            <If
              when={obsolete() && session.state() !== 'denied'}
              else={
                <>
                  <Empty
                    glyph="Wifi"
                    title={stateText(session)}
                    message={
                      session.state() === 'denied'
                        ? 'Access denied. Pair this phone again.'
                        : 'Check Wi-Fi or Tailscale.'
                    }
                  />
                  <Action
                    id="return-host"
                    title="Connection details"
                    onPress={() => phone.push({ name: 'diagnostics', session })}
                  />
                </>
              }
            >
              <Empty
                glyph="Folder"
                title="Workspace unavailable"
                message="Return to the list and reopen this workspace."
              />
              <Action title="Workspaces" onPress={phone.root} />
            </If>
          </Body>
        }
      >
        <Each of={clients()}>
          {(client) =>
            content(
              { phone, session, place, client: client(), worktree: `id:${place.tree.id}` },
              route
            )
          }
        </Each>
      </If>
    </Page>
  )
}

function Overview(props: { ctx: Context }) {
  const { phone, session, place } = props.ctx
  const scope = { session, place }
  return (
    <Body>
      <View style={{ gap: 4 }}>
        <Label size={14} ink="sub">
          {session.name()} · {place.project}
        </Label>
        <Label weight={600} size={19}>
          {place.title}
        </Label>
        <Label size={13} ink="muted" lines={2}>
          {place.tree.path}
        </Label>
      </View>
      <Group>
        <Row
          id="chats"
          title={tr('Chats')}
          glyph="MessageSquare"
          onPress={() => phone.push({ ...scope, name: 'chats' })}
        />
        <Row
          id="terminals"
          title={tr('Terminals')}
          glyph="SquareTerminal"
          onPress={() => phone.push({ ...scope, name: 'terminals' })}
        />
        <Row
          id="files"
          title={tr('Files')}
          glyph="Folder"
          onPress={() => phone.push({ ...scope, name: 'directory', path: '' })}
        />
        <If when={!place.folder}>
          <Row
            id="changes"
            title={tr('Changes')}
            glyph="GitCompareArrows"
            onPress={() => phone.push({ ...scope, name: 'changes' })}
          />
        </If>
      </Group>
    </Body>
  )
}
