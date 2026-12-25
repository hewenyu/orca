/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, List, platform, signal, View } from 'nsh'
import { Button } from 'nsh/base'
import { Haptics, isAvailable, TabBar } from 'nsh/mobile'
import { tr } from '../../desktop/i18n/language'
import type { Screen } from '../navigation'
import type { Session, Place } from '../transport/session'
import {
  Action,
  Body,
  colors,
  Empty,
  Field,
  Group,
  Icon,
  Label,
  Page,
  Row,
  Tool,
  Warning
} from './controls'
import { Intro } from './Pair'
import { Preferences, stateText } from './Settings'

const tabs = [
  { title: 'Home', icon: 'House', ios: 'house', android: 'ic_tab_house' },
  { title: 'Workspaces', icon: 'Layers', ios: 'square.stack', android: 'ic_tab_layers' },
  { title: 'Settings', icon: 'Settings', ios: 'gearshape', android: 'ic_tab_settings' }
] as const

function Tabs(props: Screen) {
  const { phone } = props
  const { tab } = phone
  if (isAvailable) {
    return (
      <TabBar
        testID="tabs"
        items={tabs.map((item) => ({
          title: tr(item.title),
          icon: platform.os === 'ios' ? item.ios : item.android
        }))}
        selectedIndex={tab()}
        onChange={({ index }) => {
          Haptics.selection()
          tab.set(index)
        }}
      />
    )
  }
  return (
    <View
      style={{
        backgroundColor: colors().base,
        borderTopWidth: 1,
        borderColor: colors().divider,
        flexDirection: 'row',
        height: 68
      }}
    >
      <Each of={tabs}>
        {(item, index) => (
          <Button
            testID={`tab-${index()}`}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}
            onPress={() => tab.set(index())}
          >
            <Icon name={item().icon} ink={tab() === index() ? 'ink' : 'muted'} size={22} />
            <Label ink={tab() === index() ? 'ink' : 'muted'} size={12} weight={500}>
              {tr(item().title)}
            </Label>
          </Button>
        )}
      </Each>
    </View>
  )
}
function Summary(props: Screen & { session: Session }) {
  const { phone, session } = props
  return (
    <View style={{ gap: 8 }}>
      <Group>
        <Row
          id={`computer-${session.address}`}
          title={session.name()}
          glyph="Laptop"
          subtitle={session.address}
          detail={stateText(session)}
          onPress={() => phone.push({ name: 'computer', session })}
        />
        <If
          when={session.connection()}
          else={
            <Row
              id="offline"
              title={tr('Connection details')}
              glyph="Network"
              onPress={() => phone.push({ name: 'diagnostics', session })}
            />
          }
        >
          <Row
            id="phone-live"
            title={tr('Workspaces')}
            glyph="Layers"
            detail={session.updated() ? String(session.places().length) : '…'}
            onPress={() => phone.push({ name: 'computer', session })}
          />
          <Each of={session.places().slice(0, 3)} key={(item) => item.tree.id}>
            {(place) => <WorkspaceRow phone={phone} session={session} place={place()} />}
          </Each>
        </If>
      </Group>
      <Warning message={session.warning()} />
    </View>
  )
}

export function Home(props: Screen) {
  const { phone } = props
  const { tab, registry } = phone
  return (
    <Page title="Sunshine" tabs>
      <View
        style={{
          height: 60,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 16,
          gap: 8
        }}
      >
        <Label weight={700} size={26} grow lines={1}>
          {tab() === 0 ? 'Sunshine' : tr(tabs[tab()].title)}
        </Label>
        <If when={registry.sessions().length && tab() !== 2}>
          <Tool
            id="add-computer"
            glyph="Plus"
            label="Add computer"
            onPress={() => phone.push({ name: 'pair' })}
          />
        </If>
      </View>
      <If
        when={tab() === 2}
        else={
          <If when={registry.sessions().length > 0} else={<Intro phone={phone} />}>
            <If when={tab() === 0} else={<Workspaces phone={phone} />}>
              <Body>
                <Label ink="sub" weight={600} size={15}>
                  {tr('Computers')}
                </Label>
                <Each of={registry.sessions()}>
                  {(item) => <Summary phone={phone} session={item()} />}
                </Each>
                <If when={registry.mode() === 'temporary'}>
                  <Group>
                    <Row
                      id="remember-home"
                      title={tr('Remember computers')}
                      subtitle={tr('Connections are forgotten when you quit.')}
                      glyph="LockOpen"
                      onPress={() => phone.push({ name: 'save' })}
                    />
                  </Group>
                </If>
              </Body>
            </If>
          </If>
        }
      >
        <Preferences phone={phone} />
      </If>
      <Tabs phone={phone} />
    </Page>
  )
}

function WorkspaceRow(p: Screen & { session: Session; place: Place; multiple?: boolean }) {
  const subtitle = () =>
    [
      p.multiple ? p.session.name() : '',
      p.place.project,
      p.place.tree.branch.replace(/^refs\/heads\//, '')
    ]
      .filter((value) => value && value !== p.place.title)
      .join(' · ')
  return (
    <Row
      id={`workspace-${p.place.title}`}
      title={p.place.title}
      glyph={p.place.tree.isPinned ? 'Pin' : p.place.folder ? 'Folder' : 'GitBranch'}
      subtitle={subtitle()}
      ink={p.place.tree.isUnread ? 'accent' : undefined}
      onPress={() => p.phone.push({ name: 'workspace', session: p.session, place: p.place })}
    />
  )
}

function Workspaces(props: Screen & { session?: Session }) {
  const { phone, session } = props
  const filter = signal('')
  const rows = computed(() => {
    const search = filter().trim().toLowerCase()
    const computers = session ? [session] : phone.registry.sessions()
    return computers.flatMap((item) =>
      item.connection()
        ? item
            .places()
            .filter((place) =>
              [place.title, place.project, place.tree.branch, item.name()].some((text) =>
                text.toLowerCase().includes(search)
              )
            )
            .map((place) => ({ session: item, place }))
        : []
    )
  })
  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Field id="find" placeholder="Search workspaces" value={filter()} onChange={filter.set} />
        </View>
        <Tool
          id="refresh"
          glyph="RefreshCw"
          label="Refresh"
          onPress={() => {
            for (const item of session ? [session] : phone.registry.sessions()) {
              void item.refresh()
            }
          }}
        />
      </View>
      <If when={session}>
        <Warning message={session?.warning() ?? ''} />
      </If>
      <If
        when={rows().length}
        else={
          <Empty
            glyph="Folder"
            title={filter() ? 'No matching workspaces' : 'No workspaces'}
            message={
              filter() ? 'Try a different search.' : 'Open a workspace on a connected computer.'
            }
          />
        }
      >
        <List
          each={rows()}
          style={{ flex: 1 }}
          keyExtractor={(item) => JSON.stringify([item.session.key, item.place.tree.id])}
          estimatedItemSize={65}
        >
          {(item) => (
            <WorkspaceRow
              phone={phone}
              session={item().session}
              place={item().place}
              multiple={!session}
            />
          )}
        </List>
      </If>
    </View>
  )
}

export function Computer(props: Screen & { session: Session }) {
  const { phone, session } = props
  return (
    <Page title={session.name()} back={phone.back}>
      <Row
        title={session.address}
        glyph="ShieldCheck"
        detail={stateText(session)}
        onPress={() => phone.push({ name: 'diagnostics', session })}
        id="diagnostics"
      />
      <If
        when={session.connection()}
        else={
          <Body>
            <Empty
              glyph="Wifi"
              title={stateText(session)}
              message={
                session.state() === 'denied'
                  ? 'Access denied. Pair this phone again.'
                  : 'Check Wi-Fi or Tailscale.'
              }
            />
            <Action id="reconnect" primary title="Reconnect" onPress={session.retry} />
          </Body>
        }
      >
        <Workspaces phone={phone} session={session} />
      </If>
    </Page>
  )
}
