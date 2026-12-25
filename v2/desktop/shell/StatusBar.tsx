/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { tr } from '../i18n/language'
import { View, signal, computed, effect, cleanup } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { Pet } from '../settings/experiments/Pet'
import { preventSleep } from '../connection'
import { Icon, Label, Tool } from '../ui/controls'
import { z } from 'zod'
import {
  commitIndexForHeadLine,
  mapBufferLinesToHead,
  splitBlameLines,
  UNCOMMITTED_LINE
} from '../../../src/shared/git/blame/blame-line-mapping'
import type { ShellProps } from './desktop'

const blameResponse = z.union([
  z.object({ kind: z.literal('untracked') }),
  z.object({
    kind: z.literal('ready'),
    headText: z.string(),
    ranges: z.array(z.number().int()),
    commits: z.array(z.object({ author: z.string(), oid: z.string() }))
  })
])

function Blame(props: ShellProps) {
  const { app } = props
  const result = signal<z.infer<typeof blameResponse>>()
  const head = computed(() => app.source.state()?.head)
  const doc = computed(() => {
    const current = app.activeCode()
    return current &&
      current.source.workspace === app.source.current() &&
      app.section() !== 'skills' &&
      app.section() !== 'settings'
      ? current
      : undefined
  })
  effect(() => {
    const source = doc()?.source
    head()
    result.set(undefined)
    if (!source) {
      return
    }
    const controller = new AbortController()
    void app.source
      .read(source.workspace, 'blame', { filePath: source.relativePath }, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          result.set(blameResponse.safeParse(value).data)
        }
      })
      .catch(() => {})
    return () => controller.abort()
  })
  const baseline = computed(() => {
    const loaded = result()
    return loaded?.kind === 'ready' ? splitBlameLines(loaded.headText) : undefined
  })
  const mapping = signal<Int32Array | null>(null)
  effect(() => {
    const lines = baseline()
    const text = doc()?.text()
    mapping.set(null)
    if (!lines || text === undefined) {
      return
    }
    const timer = setTimeout(
      () => mapping.set(mapBufferLinesToHead(lines, splitBlameLines(text))),
      120
    )
    return () => clearTimeout(timer)
  })
  const author = computed(() => {
    const buffer = doc()
    const loaded = result()
    if (!loaded || !buffer) {
      return ''
    }
    const line = mapping()?.[buffer.line() - 1]
    if (loaded.kind === 'untracked' || line === UNCOMMITTED_LINE) {
      return tr('Uncommitted changes')
    }
    if (line === undefined) {
      return ''
    }
    const commit = loaded.commits[commitIndexForHeadLine(loaded.ranges, line)]
    return commit ? `${commit.author} · ${commit.oid.slice(0, 7)}` : ''
  })
  return (
    <If when={author()}>
      <View
        class="flex-row items-center min-w-0 gap-1"
        style={{ flexShrink: 1 }}
        testID="line-blame"
      >
        <Icon name="GitCommitHorizontal" size={13} />
        <Label ink="muted-foreground" size={11}>
          {author()}
        </Label>
      </View>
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
            app.toast(tr('Sleep prevention is unavailable in this desktop session.'), true)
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
      style={{ height: 24, gap: 8, paddingHorizontal: 14, overflow: 'hidden' }}
      onContextMenu={(e) =>
        app.run(
          Menu.popup(
            [
              { label: tr('Workspace cleanup…'), onSelect: () => app.open({ kind: 'cleanup' }) },
              { label: tr('Floating workspace…'), onSelect: () => app.open({ kind: 'floating' }) },
              { label: tr('Privacy & security'), onSelect: () => app.open({ kind: 'security' }) }
            ],
            e.pagePosition
          )
        )
      }
    >
      <If when={app.prefs.device.flag('activityCenter') && app.attention().length}>
        <Button
          class="flex-row items-center rounded-lg bg-hover px-2 gap-1"
          testID="attention"
          style={{ minWidth: 0, flexShrink: 1, maxWidth: '38%' }}
          onPress={() => app.open({ kind: 'attention' })}
        >
          <Icon name="Bell" size={12} ink="notice" />
          <Label size={11}>
            {tr('{{count}} need attention', { count: app.attention().length })}
          </Label>
        </Button>
      </If>
      <View class="flex-row flex-1 min-w-0 justify-end">
        <If when={app.prefs.device.flag('showBlame')}>
          <Blame app={app} />
        </If>
      </View>
      <If when={app.floatingEnabled()}>
        <Tool
          label={tr('Floating workspace')}
          name="PanelBottom"
          testID="floating"
          side={24}
          size={13}
          active={app.floating()}
          onPress={() => app.floating.update((v) => !v)}
        />
      </If>
      <If when={app.prefs.device.flag('showAwake')}>
        <Tool
          name="Coffee"
          testID="keep-awake"
          side={24}
          size={12}
          active={awake()}
          label={awake() ? tr('Allow sleep') : tr('Prevent sleep')}
          onPress={toggleAwake}
        />
      </If>
      <If when={app.prefs.device.flag('showResources')}>
        <Tool
          name="Activity"
          testID="resources"
          side={24}
          size={12}
          label={tr('Resource usage')}
          onPress={() => app.open({ kind: 'resource' })}
        />
      </If>
      <If when={app.prefs.device.flag('showPorts')}>
        <Button
          testID="ports"
          class="flex-row items-center gap-1"
          style={{ height: 24 }}
          onPress={() => app.open({ kind: 'ports' })}
        >
          <Icon name="Plug" size={12} />
          <Label ink="muted-foreground" size={11}>
            {app.ports.owned().length}
          </Label>
        </Button>
      </If>
      <If when={app.prefs.device.flag('pet')}>
        <Pet app={app} />
      </If>
    </View>
  )
}
