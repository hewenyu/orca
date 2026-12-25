/* oxlint-disable react/jsx-no-undef -- NSH supplies Each and If. */
import { tr } from '../i18n/language'
import { signal, computed, View, token } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import {
  canStageStatusEntry,
  canUnstageStatusEntry,
  canDiscardStatusEntry
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import type { ShellProps } from '../shell/desktop'
import { Icon, Label, Tool, type Ink } from '../ui/controls'
import { fileMenu, discard } from './actions'
import { diff } from './tabs'
import type { Change } from './service'

export function ink(item: Change): Ink {
  if (item.conflictStatus === 'unresolved' || item.status === 'deleted') {
    return 'destructive'
  }
  if (item.status === 'added' || item.status === 'untracked') {
    return 'positive'
  }
  return 'notice'
}
export function Totals(props: { items: Change[] }) {
  const added = computed(() => props.items.reduce((total, item) => total + (item.added ?? 0), 0))
  const removed = computed(() =>
    props.items.reduce((total, item) => total + (item.removed ?? 0), 0)
  )
  return (
    <View class="flex-row items-center" style={{ gap: 4 }}>
      <If when={added()}>
        <Label size={11} ink="positive">{`+${added()}`}</Label>
      </If>
      <If when={removed()}>
        <Label size={11} ink="destructive">{`−${removed()}`}</Label>
      </If>
    </View>
  )
}

function FileRow(props: ShellProps & { item: Change; tree: boolean }) {
  const { app } = props
  const git = app.source
  const hover = signal(false)
  const file = computed(() => props.item.path.split('/').pop() ?? '')
  const parent = computed(() => props.item.path.split('/').slice(0, -1).join('/'))
  const staged = computed(() => props.item.area === 'staged')
  const color = computed(() => ink(props.item))
  const symbol = computed(() =>
    props.item.conflictStatus === 'unresolved' ? '!' : props.item.status[0].toUpperCase()
  )
  return (
    <View
      class="flex-row items-center"
      style={{
        height: 24,
        borderRadius: 5,
        paddingHorizontal: 7,
        gap: 5,
        backgroundColor: hover() ? token('hover') : 'transparent'
      }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onContextMenu={(e) => app.run(Menu.popup(fileMenu(app, props.item), e.pagePosition))}
    >
      <Button
        class="flex-1 flex-row items-center"
        style={{ height: 24, gap: 5, minWidth: 0, paddingLeft: props.tree && parent() ? 14 : 0 }}
        testID={`change-${props.item.area}-${props.item.path}`}
        onPress={() => app.run(diff(app, [props.item]))}
      >
        <Icon name={file().endsWith('.md') ? 'FileText' : 'FileCode'} size={13} ink={color()} />
        <Label size={12}>{file()}</Label>
        <Label size={11} grow ink="muted-foreground">
          {props.tree ? '' : parent()}
        </Label>
      </Button>
      <If
        when={hover() && !props.item.conflictStatus}
        else={
          <View class="flex-row items-center" style={{ gap: 8 }}>
            <Totals items={[props.item]} />
            <Label size={11} weight={600} ink={color()}>
              {symbol()}
            </Label>
          </View>
        }
      >
        <If when={canDiscardStatusEntry(props.item)}>
          <Tool
            name="Undo2"
            label={tr('Discard changes')}
            testID={`discard-${props.item.path}`}
            size={13}
            side={19}
            disabled={!git.ready()}
            onPress={() => discard(app, [props.item])}
          />
        </If>
        <If when={canStageStatusEntry(props.item) || canUnstageStatusEntry(props.item)}>
          <Tool
            name={staged() ? 'Minus' : 'Plus'}
            label={staged() ? tr('Unstage changes') : tr('Stage changes')}
            size={14}
            side={19}
            testID={`toggle-stage-${props.item.path}`}
            disabled={!git.ready()}
            onPress={() => app.run(git.update(staged() ? 'unstage' : 'stage', [props.item]))}
          />
        </If>
      </If>
    </View>
  )
}
export function ChangeList(
  props: ShellProps & {
    items: Change[]
    title: string
    staged?: boolean
    tree: boolean
    conflicts?: boolean
  }
) {
  const { app } = props
  const git = app.source
  const collapsed = signal(false)
  const candidates = computed(() =>
    props.items.filter(props.staged ? canUnstageStatusEntry : canStageStatusEntry)
  )
  const rows = computed(() => {
    const seen = new Set<string>()
    return props.items.map((item) => {
      const folder = item.path.split('/').slice(0, -1).join('/')
      const heading = props.tree && !seen.has(folder) ? folder : ''
      seen.add(folder)
      return { heading, item }
    })
  })
  return (
    <If when={props.items.length}>
      <View style={{ paddingTop: 10 }}>
        <View class="flex-row items-center" style={{ height: 30, paddingHorizontal: 7, gap: 4 }}>
          <Button
            class="flex-1 flex-row items-center"
            style={{ gap: 5, height: 28 }}
            onPress={() => collapsed.update((value) => !value)}
          >
            <Label
              size={12}
              weight={600}
              ink="muted-foreground"
            >{`${props.title} ${props.items.length}`}</Label>
            <Icon name={collapsed() ? 'ChevronRight' : 'ChevronDown'} size={11} />
          </Button>
          <If when={!props.conflicts}>
            <If when={!props.staged && props.items.some(canDiscardStatusEntry)}>
              <Tool
                name="Undo2"
                side={20}
                size={13}
                testID="discard-all"
                label={tr('Discard all changes')}
                disabled={!git.ready()}
                onPress={() => discard(app, props.items)}
              />
            </If>
            <Tool
              name={props.staged ? 'Minus' : 'Plus'}
              testID={props.staged ? 'unstage-all' : 'stage-all'}
              side={20}
              size={14}
              label={props.staged ? tr('Unstage all') : tr('Stage all')}
              disabled={!candidates().length || !git.ready()}
              onPress={() => app.run(git.update(props.staged ? 'unstage' : 'stage', candidates()))}
            />
            <Button
              style={{ paddingHorizontal: 5, height: 25, justifyContent: 'center' }}
              testID={props.staged ? 'staged-diff' : 'combined-diff'}
              onPress={() => app.run(diff(app, props.items, true))}
            >
              <Label size={12} weight={500} ink="muted-foreground">
                {tr('View all')}
              </Label>
            </Button>
          </If>
        </View>
        <If when={!collapsed()}>
          <Each of={rows()} key={(row) => `${row.item.area}:${row.item.path}`}>
            {(row) => (
              <View>
                <If when={row().heading}>
                  <View class="flex-row items-center gap-1" style={{ height: 24, paddingLeft: 6 }}>
                    <Icon name="Folder" size={13} />
                    <Label size={12}>{row().heading}</Label>
                  </View>
                </If>
                <FileRow app={app} item={row().item} tree={props.tree} />
              </View>
            )}
          </Each>
        </If>
      </View>
    </If>
  )
}
