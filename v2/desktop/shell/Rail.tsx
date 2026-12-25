/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, Image, platform, signal, token } from 'nsh'
import { Menu } from 'nsh/desktop'
import { type Glyph, Icon, Label, Tool } from '../ui/controls'
import type { ShellProps } from './desktop'
import type { RailItem } from './preferences'
import { applicationMenu, railMenu, railNames, railItems } from './menus'
import { tr } from '../i18n/language'
import { uiScale } from '../settings/device'
import { appBuild } from '../ui/build.generated'
import aperture from '../ui/solar-aperture.svg'
const icons: Record<RailItem, Glyph> = {
  workspaces: 'Layers',
  activity: 'Bell',
  skills: 'BookOpen',
  mobile: 'Smartphone',
  settings: 'Settings'
}
export function AppRail(props: ShellProps) {
  const app = props.app
  const { prefs } = app
  const hover = signal(false)
  const customize = () => app.run(Menu.popup(railMenu(app)))
  return (
    <View
      class="items-center"
      style={{ width: 40, paddingTop: 8, paddingBottom: 4, gap: 14 }}
      onContextMenu={customize}
    >
      <View
        style={{
          position: 'absolute',
          right: 0,
          top: 10,
          bottom: 10,
          width: 1,
          backgroundColor: token('border')
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: 0,
          top: '50%',
          marginTop: -48,
          height: 96,
          width: 14,
          zIndex: 2,
          justifyContent: 'center',
          alignItems: 'flex-end'
        }}
        accessibilityLabel={prefs.rail() ? tr('Hide rail') : tr('Keep rail open')}
        testID="rail-handle"
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        onPress={() => prefs.rail.update((v) => !v)}
      >
        <View
          class="items-center justify-center"
          style={{
            width: 18,
            height: 40,
            marginRight: -6,
            borderRadius: 9,
            opacity: hover() ? 1 : 0,
            transitionProperty: 'opacity',
            transitionDuration: prefs.device.flag('reduceVisualEffects') ? 0 : 140,
            backgroundColor: token('pill')
          }}
        >
          <If when={hover()}>
            <Icon name={prefs.rail() ? 'ChevronLeft' : 'Pin'} size={12} />
          </If>
        </View>
      </View>
      <Each of={prefs.pins().filter((item) => railItems(app).includes(item))}>
        {(item) => (
          <View>
            <Tool
              name={icons[item()]}
              side={28}
              label={tr(railNames[item()])}
              active={
                (prefs.left() || item() === 'skills' || item() === 'settings') &&
                app.section() === item()
              }
              testID={`rail-${item()}`}
              onPress={() => {
                if (item() === 'workspaces' && app.floating()) {
                  app.floating.set(false)
                  app.show('workspaces')
                } else if (
                  (item() === 'settings' || item() === 'skills') &&
                  app.section() === item()
                ) {
                  app.show('workspaces')
                } else if (prefs.left() && app.section() === item()) {
                  prefs.left.set(false)
                } else {
                  app.show(item())
                }
              }}
            />
            <If
              when={
                item() === 'activity' &&
                (app.activity().length ||
                  app.catalog.worktrees().some((w) => w.isUnread && !w.isArchived))
              }
            >
              <View
                testID="activity-unread"
                style={{
                  pointerEvents: 'none',
                  position: 'absolute',
                  top: 1,
                  right: 1,
                  width: 9,
                  height: 9,
                  borderRadius: 5,
                  borderColor: token('chrome'),
                  borderWidth: 1,
                  backgroundColor: token('notice')
                }}
              />
            </If>
          </View>
        )}
      </Each>
      <Tool
        name="Ellipsis"
        side={28}
        label={tr('Customize')}
        testID="customize-rail"
        onPress={customize}
      />
      <View class="flex-1" />
      <Tool
        name="Crosshair"
        side={28}
        label={tr('Reveal current')}
        onPress={() => {
          app.show('workspaces')
          prefs.collapsed.update((ids) => ids.filter((id) => id !== app.catalog.project()?.id))
        }}
      />
      <If when={!prefs.pins().includes('settings')}>
        <Tool
          name="Settings"
          side={28}
          label={tr('Settings')}
          testID="settings"
          active={app.section() === 'settings'}
          onPress={() => app.show(app.section() === 'settings' ? 'workspaces' : 'settings')}
        />
      </If>
    </View>
  )
}
export const collapsedTitleWidth = () =>
  platform.os === 'macos' ? Math.ceil(174 + 76 * uiScale()) : 164

export function LeftTitle(props: ShellProps & { minimal?: boolean }) {
  const { app } = props
  const { catalog } = app
  return (
    <View
      class="flex-row items-center"
      style={{ height: 36, paddingLeft: platform.os === 'macos' ? 78 : 10, paddingRight: 10 }}
    >
      <If
        when={platform.os !== 'macos'}
        else={
          <If when={app.prefs.device.flag('showAppName')}>
            <Label weight={600} size={13}>
              {appBuild.name}
            </Label>
          </If>
        }
      >
        <Image
          src={aperture}
          style={{ width: 22, height: 22, tintColor: token('foreground'), marginRight: 5 }}
        />
        <Tool
          name="Ellipsis"
          label={tr('Application menu')}
          testID="app-menu"
          onPress={() => app.run(Menu.popup(applicationMenu(app)))}
        />
      </If>
      <If when={!props.minimal}>
        <View style={{ width: 9 }} />
        <Tool
          name="PanelLeft"
          label={tr('Toggle sidebar')}
          testID="toggle-left"
          binding={app.shortcuts.bindings('sidebar.left.toggle')[0]}

          onPress={app.toggleLeft}
        />
        <View class="flex-1" />
        <Tool
          name="ArrowLeft"
          label={tr('Go back')}
          testID="back"
          binding={app.shortcuts.bindings('worktree.history.back')[0]}
          side={24}
          size={15}
          disabled={catalog.target(-1) < 0}
          onPress={() => app.navigate(-1)}
        />
        <Tool
          name="ArrowRight"
          label={tr('Go forward')}
          testID="forward"
          binding={app.shortcuts.bindings('worktree.history.forward')[0]}
          side={24}
          size={15}
          disabled={catalog.target(1) < 0}
          onPress={() => app.navigate(1)}
        />
      </If>
    </View>
  )
}
export function RightTitle(props: ShellProps) {
  return (
    <View class="flex-row items-center justify-end" style={{ height: 36, paddingRight: 8 }}>
      <Tool
        name="PanelRight"
        testID="toggle-right"
        binding={props.app.shortcuts.bindings('sidebar.right.toggle')[0]}

        label={tr('Toggle right sidebar')}
        onPress={() => props.app.prefs.right.update((v) => !v)}
      />
    </View>
  )
}

export function HiddenRail(props: ShellProps) {
  const peek = signal(false)
  return (
    <View
      testID="rail-edge"
      class="bg-chrome"
      style={{
        position: 'absolute',
        left: 0,
        top: 36,
        bottom: 24,
        width: peek() ? 40 : 4,
        zIndex: 10
      }}
      onMouseEnter={() => peek.set(true)}
      onMouseLeave={() => peek.set(false)}
    >
      <If when={peek()}>
        <AppRail app={props.app} />
      </If>
    </View>
  )
}
