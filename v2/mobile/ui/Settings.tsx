/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { appInfo, platform, signal, View } from 'nsh'
import { tr, languages, languageName } from '../../desktop/i18n/language'
import type { Screen } from '../navigation'
import type { Session } from '../transport/session'
import { Action, Body, colors, Group, Label, Page, Row, Tool, Warning, notice } from './controls'

export function stateText(item: Session) {
  return tr(
    {
      connecting: 'Connecting…',
      connected: 'Connected',
      denied: 'Pair again',
      offline: 'Offline',
      paused: 'Paused'
    }[item.state()]
  )
}
export function Preferences(props: Screen) {
  const { phone } = props
  const { registry, prefs } = phone
  const themes = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' }
  ] as const
  return (
    <Body>
      <Group title="Computers">
        <Each of={registry.sessions()}>
          {(item) => (
            <Row
              id={`diagnose-${item().address}`}
              glyph="Laptop"
              title={item().name()}
              subtitle={item().address}
              detail={stateText(item())}
              onPress={() => phone.push({ name: 'diagnostics', session: item() })}
            />
          )}
        </Each>
        <Row
          id="settings-add"
          glyph="Plus"
          title={tr('Add computer')}
          onPress={() => phone.push({ name: 'pair' })}
        />
      </Group>
      <If when={registry.sessions().length}>
        <View style={{ gap: 8 }}>
          <Group>
            <If
              when={registry.mode() === 'temporary'}
              else={
                <Row
                  id="lock"
                  title={tr('Lock now')}
                  glyph="Lock"
                  disabled={registry.busy()}
                  onPress={registry.lock}
                />
              }
            >
              <Row
                id="remember"
                title={tr('Remember computers')}
                glyph="LockOpen"
                onPress={() => phone.push({ name: 'save' })}
              />
            </If>
          </Group>
          <Label size={13} ink="sub">
            {tr(
              registry.mode() === 'temporary'
                ? 'Connections are forgotten when you quit.'
                : 'Saved connections lock after two minutes in the background.'
            )}
          </Label>
        </View>
      </If>
      <Group title="Appearance">
        <Row
          id="language"
          title={tr('Language')}
          glyph="Globe"
          detail={languageName(prefs.language())}
          onPress={() => phone.push({ name: 'language' })}
        />
        <Each of={themes}>
          {(theme) => (
            <Row
              id={`theme-${theme().id}`}
              title={tr(theme().label)}
              selected={prefs.theme() === theme().id}
              onPress={() => prefs.change({ theme: theme().id })}
            />
          )}
        </Each>
      </Group>
      <Group title="Terminal">
        <View
          style={{
            backgroundColor: colors().panel,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 14,
            gap: 6,
            minHeight: 52
          }}
        >
          <Label grow>{tr('Font size')}</Label>
          <Tool
            id="font-smaller"
            glyph="Minus"
            label="Decrease font size"
            disabled={prefs.font() === 9}
            onPress={() => prefs.change({ font: prefs.font() - 1 })}
          />
          <Label>{prefs.font()}</Label>
          <Tool
            id="font-larger"
            glyph="Plus"
            label="Increase font size"
            disabled={prefs.font() === 21}
            onPress={() => prefs.change({ font: prefs.font() + 1 })}
          />
        </View>
      </Group>
      <Warning message={prefs.warning()} />
      <Label center ink="sub" size={13}>
        Sunshine {appInfo().version} · {platform.os}
      </Label>
    </Body>
  )
}

export function Languages(props: Screen) {
  const { phone } = props
  return (
    <Page title={tr('Language')} back={phone.back}>
      <Body>
        <Group>
          <Each of={languages}>
            {(lang) => (
              <Row
                id={`language-${lang()}`}
                title={languageName(lang())}
                selected={phone.prefs.language() === lang()}
                onPress={() => phone.prefs.change({ language: lang() })}
              />
            )}
          </Each>
        </Group>
        <Warning message={phone.prefs.warning()} />
      </Body>
    </Page>
  )
}

export function Diagnostics(props: Screen & { session: Session }) {
  const { phone, session } = props
  const confirming = signal(false)
  const error = signal('')
  const { registry } = phone
  return (
    <Page title={tr('Connection details')} back={phone.back}>
      <Body>
        <Group title="Computer">
          <Row
            title={session.name()}
            subtitle={session.address}
            glyph="Laptop"
            detail={stateText(session)}
          />
          <Row title={tr('Encryption')} detail="E2EE v2" glyph="ShieldCheck" />
          <If when={session.info()}>
            {(info) => (
              <>
                <Row title={tr('Platform')} detail={info().platform} />
                <Row title={tr('Runtime version')} detail={info().version} />
                <Row title={tr('Protocol')} detail={String(info().protocol)} />
              </>
            )}
          </If>
          <If when={session.updated()}>
            <Row
              title={tr('Last synced')}
              detail={new Date(session.updated()).toLocaleTimeString()}
            />
          </If>
        </Group>
        <If
          when={session.state() === 'denied'}
          else={
            <Action
              id="retry-host"
              title="Reconnect"
              glyph="RefreshCw"
              disabled={session.state() === 'connecting'}
              onPress={session.retry}
            />
          }
        >
          <Action
            id="repair-host"
            title="Pair again"
            primary
            onPress={() => phone.push({ name: 'pair' })}
          />
        </If>
        <If
          when={confirming()}
          else={
            <Group>
              <Row
                id="forget"
                title={tr('Forget computer')}
                ink="danger"
                glyph="Trash2"
                onPress={() => confirming.set(true)}
              />
            </Group>
          }
        >
          <Label weight={600}>{tr('Forget computer?')}</Label>
          <Label ink="sub">
            {tr(
              'This removes the connection from this device. Revoke access on your computer in Settings → Mobile.'
            )}
          </Label>
          <Warning message={error()} />
          <Action
            id="forget-confirm"
            title="Forget computer"
            disabled={registry.busy()}
            onPress={() => void registry.forget(session).catch((e) => error.set(notice(e)))}
          />
          <Action
            id="forget-cancel"
            title="Cancel"
            disabled={registry.busy()}
            onPress={() => confirming.set(false)}
          />
        </If>
      </Body>
    </Page>
  )
}
