/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Scroll, Text, View, computed, effect, signal, token } from 'nsh'
import { Menu } from 'nsh/desktop'
import { Geist, Icon, Label, Row, Tool, Divider } from '../ui/controls'
import type { ShellProps } from './desktop'
import { label, record, records, errorText } from './catalog'
import { railMenu, railNames } from './menus'
import { installedAgents, agentNames, type Agent } from '../workspaces/agents'
import type { Mode } from './preferences'

function Activity(props: ShellProps) {
  const app = props.app
  const items = computed(() => {
    const live = [
      ...app.attention(),
      ...app
        .sessions()
        .filter((row) => row.state === 'done' && Number(row.receivedAt) > app.readAt())
    ]
    const hidden = new Set<unknown>()
    const rows = [...live]
    for (const event of app.notifications()) {
      if (event.type === 'dismiss') {
        hidden.add(event.notificationId)
      } else if (
        event.type === 'notification' &&
        !hidden.has(event.notificationId) &&
        Number(event.emittedAt ?? Infinity) > app.readAt() &&
        !live.some((row) => row.paneKey && row.paneKey === event.paneKey)
      ) {
        if (event.notificationId) {
          hidden.add(event.notificationId)
        }
        rows.push(event)
      }
    }
    return rows
  })
  function read() {
    app.readAt.set(Date.now())
    app.notifications.set([])
    for (const workspace of app.catalog.worktrees()) {
      if (workspace.isUnread && !workspace.isArchived) {
        app.run(app.editTree(workspace, { isUnread: false, acknowledgeAttention: true }))
      }
    }
  }
  return (
    <View class="flex-1" testID="activity">
      <View class="flex-row items-center" style={{ height: 32, paddingLeft: 8 }}>
        <Label weight={600} ink="subtle" grow>
          Activity
        </Label>
        <Tool
          name="CheckCheck"
          label="Mark all as read"
          onPress={read}
          disabled={!items().length && !app.catalog.worktrees().some((w) => w.isUnread)}
        />
      </View>
      <If
        when={items().length}
        else={
          <View class="items-center" style={{ paddingTop: 46, paddingHorizontal: 22, gap: 7 }}>
            <Icon name="CheckCheck" size={20} />
            <Label weight={500}>You’re all caught up</Label>
            <Text
              style={{
                fontFamily: Geist,
                fontSize: 12,
                lineHeight: 19,
                color: token('muted-foreground'),
                textAlign: 'center'
              }}
            >
              Agents waiting on you, bots with tasks for you and finished work show up here. Running
              agents stay on their workspace cards.
            </Text>
          </View>
        }
      >
        <Scroll class="flex-1">
          <Each of={items()}>
            {(event) => {
              const tree = () =>
                app.catalog.worktrees().find((w) => w.id === event().worktreeId && !w.isArchived)
              const open = () => {
                const id = tree()?.id
                if (!id) {
                  return
                }
                app.select(id)
                const tabId = event().tabId
                if (typeof tabId === 'string') {
                  const group = app.dock.layout()?.groups.find((g) => g.tabIds.includes(tabId))
                  if (group) {
                    app.dock.focus(group.id, tabId)
                  }
                }
              }
              return (
                <View style={{ paddingVertical: 6 }}>
                  <Row
                    icon={event().state === 'done' ? 'CircleCheck' : 'Bell'}
                    label={String(event().title ?? event().agentType ?? 'Agent')}
                    shortcut={String(event().state ?? '')}
                    onPress={open}
                    disabled={!tree()}
                  />
                  <View style={{ paddingHorizontal: 9, gap: 3 }}>
                    <Label lines={3} size={12}>
                      {String(event().body ?? event().prompt ?? '')}
                    </Label>
                    <If when={tree()}>
                      {(w) => (
                        <Label size={11} ink="muted-foreground">
                          {label(w())}
                        </Label>
                      )}
                    </If>
                  </View>
                </View>
              )
            }}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}

function Skills(props: ShellProps) {
  const app = props.app
  const skills = signal<Record<string, unknown>[]>([])
  const error = signal('')
  const loading = signal(false)
  const revision = signal(0)
  const expanded = signal('')
  effect(() => {
    revision()
    const tree = app.catalog.active()
    const controller = new AbortController()
    loading.set(true)
    error.set('')
    skills.set([])
    void app.client
      .call(
        'skills.discover',
        tree ? { cwd: tree.path, worktreeId: tree.id } : {},
        30000,
        controller.signal
      )
      .then((value) => {
        if (!controller.signal.aborted && record(value)) {
          skills.set(records(value.skills))
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          error.set(errorText(e))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          loading.set(false)
        }
      })
    return () => controller.abort()
  })
  return (
    <View class="flex-1" testID="skills">
      <View class="flex-row items-center" style={{ height: 32, paddingLeft: 8 }}>
        <Label grow ink="subtle" weight={600}>
          Skills
        </Label>
        <Tool label="Refresh" name="RefreshCw" onPress={() => revision.update((n) => n + 1)} />
      </View>
      <Scroll class="flex-1">
        <Each of={skills()}>
          {(skill) => (
            <View>
              <Row
                icon="BookOpen"
                label={String(skill().name)}
                onPress={() =>
                  expanded.update((id) => (id === skill().id ? '' : String(skill().id)))
                }
              />
              <If when={expanded() === skill().id}>
                <View style={{ gap: 5, padding: 9 }}>
                  <Label lines={12} size={12}>
                    {String(skill().description ?? '')}
                  </Label>
                  <Label lines={3} size={11} ink="muted-foreground">
                    {String(skill().directoryPath ?? '')}
                  </Label>
                </View>
              </If>
            </View>
          )}
        </Each>
        <If when={!skills().length}>
          <View class="p-2">
            <Label ink={error() ? 'destructive' : 'muted-foreground'} lines={6}>
              {error() ||
                (loading() ? 'Discovering local skills…' : 'No skills found in this workspace.')}
            </Label>
          </View>
        </If>
      </Scroll>
    </View>
  )
}

function Mobile(props: ShellProps) {
  const app = props.app
  const devices = signal<Record<string, unknown>[]>([])
  effect(() => {
    if (app.surface()) {
      return
    }
    const controller = new AbortController()
    void app.client
      .call('pairing.listDevices', {}, 15000, controller.signal)
      .then((value) => {
        if (record(value) && !controller.signal.aborted) {
          devices.set(records(value.devices))
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          app.fail(error)
        }
      })
    return () => controller.abort()
  })
  return (
    <View class="flex-1" testID="mobile">
      <View style={{ gap: 8, padding: 8 }}>
        <Label weight={600} ink="subtle">
          Mobile
        </Label>
        <Label weight={500}>{`Paired devices (${devices().length})`}</Label>
        <Label size={12} lines={6} ink="muted-foreground">
          To connect a phone, run sunshine-headless-daemon --lan on a trusted network. Paired
          devices use end-to-end encryption.
        </Label>
      </View>
      <Scroll class="flex-1">
        <Each of={devices()}>
          {(device) => (
            <Row
              icon="Smartphone"
              label={String(device().label ?? device().name ?? device().deviceId)}
              onPress={() => app.open({ kind: 'security' })}
            />
          )}
        </Each>
        <Row
          icon="ShieldCheck"
          label="Manage access…"
          onPress={() => app.open({ kind: 'security' })}
        />
      </Scroll>
    </View>
  )
}

function Settings(props: ShellProps) {
  const app = props.app
  const prefs = app.prefs
  const agents = signal<Agent[]>()
  const modes: Mode[] = ['system', 'light', 'dark']
  effect(() => {
    let active = true
    void installedAgents(app, app.catalog.project()?.id)
      .then((list) => {
        if (active) {
          agents.set(list)
        }
      })
      .catch(app.fail)
    return () => {
      active = false
    }
  })
  return (
    <Scroll class="flex-1" testID="settings-contents">
      <View style={{ height: 32, paddingLeft: 8, justifyContent: 'center' }}>
        <Label weight={600} ink="subtle">
          Settings
        </Label>
      </View>
      <View class="p-2">
        <Label weight={500}>Appearance</Label>
      </View>
      <Each of={modes}>
        {(mode) => (
          <Row
            label={mode()[0].toUpperCase() + mode().slice(1)}
            icon={mode() === 'light' ? 'Sun' : mode() === 'dark' ? 'Moon' : 'Monitor'}
            testID={`appearance-${mode()}`}
            active={prefs.appearance() === mode()}
            onPress={() => prefs.appearance.set(mode())}
          />
        )}
      </Each>
      <Divider />
      <Row
        icon="SlidersHorizontal"
        label="Customize rail…"
        onPress={() => app.run(Menu.popup(railMenu(app)))}
      />
      <Row
        icon="ListChecks"
        label="Onboarding checklist"
        onPress={() => app.open({ kind: 'onboarding' })}
      />
      <Row
        icon="PanelBottom"
        label="Floating workspace"
        testID="settings-floating"
        onPress={() => app.open({ kind: 'floating' })}
      />
      <Row icon="Archive" label="Workspace cleanup" onPress={() => app.open({ kind: 'cleanup' })} />
      <Row icon="Smartphone" label="Mobile" onPress={() => app.show('mobile')} />
      <Row
        icon="ShieldCheck"
        label="Privacy & security"
        testID="settings-security"
        onPress={() => app.open({ kind: 'security' })}
      />
      <Row icon="Activity" label="Resource usage" onPress={() => app.open({ kind: 'resource' })} />
      <Divider />
      <View style={{ gap: 4, padding: 8 }}>
        <Label weight={500}>Detected agents</Label>
        <Label lines={3} size={12} ink="muted-foreground">
          {agents()
            ?.map((name) => agentNames[name])
            .join(', ') || (agents() ? 'No local agents detected.' : 'Checking…')}
        </Label>
      </View>
    </Scroll>
  )
}

export function Section(props: ShellProps) {
  const app = props.app
  return (
    <View
      class="flex-1 min-w-0"
      style={{ paddingTop: 8, paddingHorizontal: 8 }}
      accessibilityLabel={railNames[app.section()]}
    >
      <If when={app.section() === 'activity'}>
        <Activity app={app} />
      </If>
      <If when={app.section() === 'skills'}>
        <Skills app={app} />
      </If>
      <If when={app.section() === 'mobile'}>
        <Mobile app={app} />
      </If>
      <If when={app.section() === 'settings'}>
        <Settings app={app} />
      </If>
    </View>
  )
}
