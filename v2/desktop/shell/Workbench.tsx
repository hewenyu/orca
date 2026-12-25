/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { tr } from '../i18n/language'
import { Image, platform, Scroll, View, token, computed, windowSize } from 'nsh'
import { ResizablePanelGroup, ResizablePanel } from 'nsh/base'
import type { ShellProps } from './desktop'
import { installMenus, newWorkspace } from './menus'
import { Settings } from '../settings/Settings'
import { publishTerminalAppearance } from '../console/appearance'
import { Skills } from '../skills/Skills'
import { Section } from './Sections'
import { Sidebar } from '../workspaces/Sidebar'
import { AppRail, collapsedTitleWidth, HiddenRail, LeftTitle, RightTitle } from './Rail'
import { Dock } from '../panes/Dock'
import { Inspector } from '../panes/Inspector'
import { StatusBar } from './StatusBar'
import { Surfaces } from './Surfaces'
import { uiScale } from '../settings/device'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { appBuild } from '../ui/build.generated'
import logo from '../ui/brand.png'
import { elevation } from '../ui/surfaces'
import { Label, Action, Tool } from '../ui/controls'

function Landing(props: ShellProps) {
  const app = props.app
  const guide = [
    ['workspace.create', 'Create workspace'],
    ['worktree.navigateUp', 'Move up workspace'],
    ['worktree.navigateDown', 'Move down workspace']
  ] as const
  return (
    <Scroll
      class="flex-1 bg-background"
      testID="landing"
      contentStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 44,
        paddingHorizontal: 12,
        gap: 12
      }}
    >
      <View style={{ borderRadius: 19, boxShadow: elevation.floating }}>
        <Image src={logo} style={{ width: 80, height: 80 }} />
      </View>
      <Label size={34} weight={700}>
        {appBuild.name.toUpperCase()}
      </Label>
      <Label ink="muted-foreground" lines={2}>
        {app.catalog.projects().length
          ? tr('Create a workspace to get started.')
          : tr('Add a project to get started.')}
      </Label>
      <View class="flex-row justify-center gap-2" style={{ flexWrap: 'wrap', maxWidth: '100%' }}>
        <Action
          icon="FolderPlus"
          label={tr('Add project')}
          onPress={() => app.open({ kind: 'add' })}
        />
        <Action
          icon="GitBranchPlus"
          label={tr('Create workspace')}
          onPress={() => newWorkspace(app)}
        />
      </View>
      <View style={{ width: 340, maxWidth: '100%', gap: 7, marginTop: 24 }}>
        <Each of={guide}>
          {(entry) => (
            <If when={app.shortcuts.bindings(entry()[0])[0]}>
              {(binding) => (
                <View class="flex-row items-center gap-2">
                  <Label ink="muted-foreground" grow lines={2}>
                    {tr(entry()[1])}
                  </Label>
                  <ShortcutKeyCombo large binding={binding()} />
                </View>
              )}
            </If>
          )}
        </Each>
      </View>
    </Scroll>
  )
}

function ToastStack(props: ShellProps) {
  const app = props.app
  return (
    <If when={app.notices().length}>
      <View style={{ position: 'absolute', right: 16, bottom: 36, width: 330, gap: 8 }}>
        <Each of={app.notices()} key={(n) => n.id}>
          {(notice) => (
            <View
              class="flex-row items-center bg-notice-surface"
              style={{
                padding: 12,
                borderRadius: 10,
                gap: 8,
                borderWidth: 1,
                borderColor: token('notice-border'),
                boxShadow: elevation.notice()
              }}
            >
              <Label lines={5} grow ink={notice().danger ? 'destructive' : 'foreground'}>
                {notice().message}
              </Label>
              <Tool
                name="X"
                label={tr('Dismiss')}
                side={22}
                size={13}
                onPress={() => app.dismiss(notice().id)}
              />
            </View>
          )}
        </Each>
      </View>
    </If>
  )
}

export function Workbench(props: ShellProps) {
  const app = props.app
  const prefs = app.prefs
  const { leftVisible } = app
  const rightVisible = () => prefs.right() && app.section() !== 'skills'
  const minimum = () => (platform.os === 'macos' ? Math.ceil(172 + 64 * uiScale()) : 220)
  const width = computed(() => Math.max(minimum() + 250, windowSize().width - 350))
  const leftWidth = computed(() =>
    Math.min(Math.max(minimum(), prefs.leftWidth()), width() - (rightVisible() ? 250 : 0))
  )
  const rightWidth = computed(() =>
    Math.min(prefs.rightWidth(), width() - (leftVisible() ? leftWidth() : 0))
  )
  installMenus(app)
  publishTerminalAppearance(app)
  return (
    <View class="flex-1 bg-chrome" testID="workbench">
      <If when={app.section() !== 'settings'} else={<Settings app={app} />}>
        <ResizablePanelGroup
          axis="horizontal"
          class="flex-1"
          handleClass="bg-border group-hover:bg-ring"
          handleAccessibilityLabel="Resize sidebar"
          renderHandle={(h) => (
            <View
              testID={`sidebar-divider-${h.index}`}
              style={{
                width: 1,
                height: 38,
                borderRadius: 1,
                backgroundColor: h.state === 'idle' ? 'transparent' : token('subtle')
              }}
            />
          )}
        >
          <ResizablePanel
            fixed
            visible={leftVisible()}
            size={leftWidth()}
            minSize={minimum()}
            maxSize={680}
            onResize={(e) => prefs.leftWidth.set(e.size)}
          >
            <LeftTitle app={app} />
            <View class="flex-1 flex-row">
              <If when={prefs.rail()}>
                <AppRail app={app} />
              </If>
              <If
                when={app.section() === 'workspaces' || app.section() === 'skills'}
                else={<Section app={app} />}
              >
                <Sidebar app={app} />
              </If>
            </View>
          </ResizablePanel>
          <ResizablePanel minSize={350}>
            <View class="flex-row flex-1">
              <If when={!leftVisible() && prefs.rail()}>
                <View class="flex-row" style={{ paddingTop: 36 }}>
                  <AppRail app={app} />
                </View>
              </If>
              <View class="flex-1 min-w-0" style={{ marginRight: rightVisible() ? 0 : 6 }}>
                <If when={app.section() !== 'skills'} else={<Skills app={app} />}>
                  <If when={app.workspace()} else={<Landing app={app} />}>
                    <Dock app={app} />
                  </If>
                </If>
              </View>
              <If when={!leftVisible()}>
                <View
                  class="bg-chrome"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: collapsedTitleWidth()
                  }}
                >
                  <LeftTitle app={app} />
                </View>
              </If>
              <If when={!prefs.right() && app.section() !== 'skills'}>
                <View style={{ position: 'absolute', right: 6, top: 0 }}>
                  <RightTitle app={app} />
                </View>
              </If>
            </View>
          </ResizablePanel>
          <ResizablePanel
            fixed
            visible={rightVisible()}
            size={rightWidth()}
            minSize={250}
            maxSize={680}
            onResize={(e) => prefs.rightWidth.set(e.size)}
          >
            <Inspector app={app} />
          </ResizablePanel>
        </ResizablePanelGroup>
      </If>
      <StatusBar app={app} />
      <If when={!prefs.rail()}>
        <HiddenRail app={app} />
      </If>
      <Surfaces app={app} />
      <ToastStack app={app} />
    </View>
  )
}
