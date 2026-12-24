/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, signal, effect, cleanup } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { preventSleep } from '../connection'
import { Icon, Label, Tool } from '../ui/controls'
import { record, records } from './catalog'
import { switchPanel } from './menus'
import type { ShellProps } from './desktop'
function Blame(props: ShellProps) {
  const app = props.app
  const author = signal('')
  effect(() => {
    const tree = app.catalog.active()
    const tab = app.dock.tab(app.dock.group())
    const file = app.dock.layout()?.editorFiles.find((f) => f.filePath === tab?.entityId)
    const line = app.line() ?? 1
    author.set('')
    if (!tree || !file || !app.git() || tab?.kind !== 'editor') {
      return
    }
    const controller = new AbortController()
    void app.client
      .call(
        'git.blame',
        { worktree: `id:${tree.id}`, filePath: file.relativePath },
        30000,
        controller.signal
      )
      .then((value) => {
        if (controller.signal.aborted || !record(value) || !Array.isArray(value.ranges)) {
          return
        }
        const commits = records(value.commits)
        for (let i = 0; i < value.ranges.length; i += 3) {
          const [from, len, index] = value.ranges.slice(i, i + 3)
          if (line >= from && line < from + len && commits[index]) {
            author.set(
              `${String(commits[index].author ?? 'Unknown')} · ${String(commits[index].oid).slice(0, 7)}`
            )
            break
          }
        }
      })
      .catch(() => {})
    return () => controller.abort()
  })
  return (
    <If when={author()}>
      <Label ink="muted-foreground" size={11}>
        {author()}
      </Label>
    </If>
  )
}
export function StatusBar(props: ShellProps) {
  const { app } = props
  const awake = signal(false)
  let stop: (() => void) | undefined
  function toggleAwake() {
    if (stop) {
      const release = stop
      stop = undefined
      release()
      awake.set(false)
      return
    }
    try {
      const release = preventSleep(
        () => {
          if (stop === release) {
            awake.set(true)
          }
        },
        () => {
          if (stop === release) {
            stop = undefined
            awake.set(false)
            app.toast('Sleep prevention is unavailable in this desktop session.', true)
          }
        }
      )
      stop = release
    } catch (error) {
      app.fail(error)
    }
  }
  cleanup(() => {
    const release = stop
    stop = undefined
    release?.()
  })
  return (
    <View
      class="flex-row items-center bg-chrome"
      testID="status-bar"
      style={{ height: 24, gap: 8, paddingHorizontal: 14 }}
      onContextMenu={(e) =>
        app.run(
          Menu.popup(
            [
              { label: 'Workspace cleanup…', onSelect: () => app.open({ kind: 'cleanup' }) },
              { label: 'Floating workspace…', onSelect: () => app.open({ kind: 'floating' }) },
              { label: 'Privacy & security', onSelect: () => app.open({ kind: 'security' }) }
            ],
            e.pagePosition
          )
        )
      }
    >
      <If when={app.attention().length}>
        <Button
          class="flex-row items-center rounded-lg bg-hover px-2 gap-1"
          onPress={() => app.show('activity')}
        >
          <Icon name="Bell" size={12} ink="notice" />
          <Label size={11}>{`${app.attention().length} need attention`}</Label>
        </Button>
      </If>
      <View class="flex-1" />
      <Blame app={app} />
      <If when={app.floatingEnabled()}>
        <Tool
          label="Floating workspace"
          name="PanelBottom"
          testID="floating"
          side={24}
          size={13}
          active={app.floating()}
          onPress={() => app.floating.update((v) => !v)}
        />
      </If>
      <Tool
        name="Coffee"
        testID="keep-awake"
        side={24}
        size={12}
        active={awake()}
        label={awake() ? 'Allow sleep' : 'Prevent sleep'}
        onPress={toggleAwake}
      />
      <Tool
        name="Activity"
        testID="resources"
        side={24}
        size={12}
        label="Resource usage"
        onPress={() => app.open({ kind: 'resource' })}
      />
      <Button
        testID="ports"
        class="flex-row items-center gap-1"
        style={{ height: 24 }}
        onPress={() => switchPanel(app, 'ports')}
      >
        <Icon name="Plug" size={12} />
        <Label ink="muted-foreground" size={11}>
          {app.ports().length}
        </Label>
      </Button>
    </View>
  )
}
