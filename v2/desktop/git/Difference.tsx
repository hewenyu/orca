/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Image, Scroll, Text, View, token, signal, effect, computed } from 'nsh'
import { Button, DiffView, type DiffLine, type DiffViewRef, type DiffLineRange } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { Note } from './Note'
import { OtherNotes, SharedNote } from './SharedNote'
import { workspaceNotes } from './workspace-notes'
import { Tool, Label, Action } from '../ui/controls'
import { tr } from '../i18n/language'
import { language, openFile } from '../panes/files'
import { draftMenu } from '../chat/open'
import { notePrompt, groupNotes } from './review'
import { paths, combined, readDiff, type DiffSpec, type Comparison } from './comparison'
import { bind } from '../shortcuts/dispatch'
import { diff, commitDiff, openGitView } from './tabs'

type Props = ShellProps & { path: string; tabId: string; spec: DiffSpec; group: string }
export function Difference(props: Props) {
  const { app, tabId, spec, path } = props
  const git = app.source
  const files = paths(spec, path)
  const multi = spec.diffSource?.startsWith('combined-')
  const value = signal<Comparison>()
  const patch = signal('')
  const skipped = signal<string[]>([])
  const busy = signal(true)
  const split = signal(app.prefs.device.flag('splitDiff'))
  const wrap = signal(app.prefs.device.flag('wrap'))
  const visible = (code = '') =>
    app.prefs.device.flag('diffShowWhitespace')
      ? code.replaceAll(' ', '·').replaceAll('\t', '→')
      : code
  const error = signal('')
  const ref = signal<DiffViewRef>()
  const selected = signal<DiffLineRange | null>()
  const workspace = workspaceNotes(
    app,
    tabId,
    multi || spec.commitCompare || spec.branchCompare ? undefined : files[0],
    value
  )
  const notes = computed(() => app.reviews.list(tabId))
  const groups = computed(() => groupNotes(notes(), value()))
  const prompt = computed(() => notePrompt(groups().active))
  function move(direction: 'nextHunk' | 'previousHunk') {
    const node = ref()
    if (node) {
      app.run(node[direction]())
    }
  }
  function add(line?: DiffLine) {
    const data = value()
    if (!data || data.binary || error()) {
      return
    }
    const range = selected()
    const point =
      line ?? (range ? { side: range.side, line: range.end } : ({ side: 'new', line: 0 } as const))
    const code = (point.side === 'new' ? data.modified : data.original).split(/\r?\n/)[point.line]
    if (code === undefined) {
      return
    }
    app.reviews.add(tabId, path, point, code)
  }
  function open(path: string) {
    const commit = spec.commitCompare
    if (commit) {
      app.run(commitDiff(app, commit.commitOid, commit.subject ?? '', path))
      return
    }
    const branch = spec.branchCompare
    if (branch) {
      const file = spec.branchEntriesSnapshot?.find((f) => f.path === path)
      if (file) {
        app.run(
          openGitView(app, app.workspace(), path, `branch:${branch.compareVersion}:${path}`, {
            mode: 'diff',
            diffSource: 'branch',
            branchCompare: branch,
            branchEntriesSnapshot: [file]
          })
        )
      }
      return
    }
    const entry = spec.uncommittedEntriesSnapshot?.find((item) => item.path === path)
    if (entry) {
      app.run(diff(app, [entry]))
    }
  }
  effect(() => {
    if (app.dock.group() !== props.group || app.dock.selected(props.group) !== tabId) {
      return
    }
    return bind(app, {
      'editor.nextChange': () => move('nextHunk'),
      'editor.previousChange': () => move('previousHunk'),
      'editor.toggleWordWrap': () => wrap.update((v) => !v),
      'editor.addReviewNote': () => add(),
      'editor.toggleChangesView': () => {
        if (!multi) {
          app.run(openFile(app, path))
        }
      },
      'sourceControl.sendReviewNotes': () => {
        if (prompt() && !error()) {
          app.run(Menu.popup(draftMenu(app, prompt())))
        }
      }
    })
  })
  function menu() {
    const rows: MenuItem[] = [
      { label: tr('Word wrap'), checked: wrap(), onSelect: () => wrap.update((v) => !v) },
      { label: tr('Expand all'), onSelect: () => ref()?.expandAll() },
      { label: tr('Collapse unchanged lines'), onSelect: () => ref()?.collapseAll() },
      { label: tr('Refresh'), onSelect: git.refresh }
    ]
    if (multi) {
      rows.push(
        { type: 'separator' },
        ...files.map((item) => ({ label: item.path, onSelect: () => open(item.path) }))
      )
    }
    app.run(Menu.popup(rows))
  }
  effect(() => {
    const id = app.workspace()
    if (!spec.commitCompare && !spec.branchCompare) {
      app.filesVersion()
    }
    const controller = new AbortController()
    const stop = controller.signal
    const get = async () => {
      if (multi) {
        const result = await combined(git, id, spec, files, stop)
        if (stop.aborted) {
          return
        }
        patch.set(result.patch)
        skipped.set(result.skipped)
      } else {
        const next = await readDiff(git, id, spec, files[0], stop)
        if (stop.aborted) {
          return
        }
        selected.set(null)
        value.set(next)
      }
      error.set('')
    }
    void get()
      .catch((e) => {
        if (!stop.aborted) {
          error.set(errorText(e))
        }
      })
      .finally(() => {
        if (!stop.aborted) {
          busy.set(false)
        }
      })
    return () => controller.abort()
  })
  return (
    <View
      class="flex-1 min-h-0 bg-background"
      testID="diff-tab"
      onPressDown={() => app.dock.focus(props.group, tabId)}
    >
      <View
        class="flex-row items-center"
        style={{
          height: 34,
          gap: 2,
          paddingHorizontal: 12,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Text
          style={{
            flex: 1,
            fontFamily: 'monospace',
            fontSize: 12,
            numberOfLines: 1,
            color: token('muted-foreground')
          }}
        >
          {multi
            ? `${spec.commitCompare?.subject || (spec.diffSource === 'combined-uncommitted' ? tr(path) : path)} · ${tr('{{count}} files', { count: files.length })}`
            : tr('{{path}} (diff)', { path: `${app.catalog.active()?.path}/${path}` })}
        </Text>
        <If when={!multi}>
          <If when={prompt() && !error()}>
            <Action
              testID="send-comments"
              label={tr('Send {{count}} to Agent', {
                count: groups().active.filter((n) => n.text.trim()).length
              })}
              onPress={() => app.run(Menu.popup(draftMenu(app, prompt())))}
            />
          </If>
          <Tool
            name="MessageSquare"
            size={13}
            label={tr('Add a line comment')}
            testID="new-comment"
            disabled={!value() || value()?.binary}
            onPress={() => add()}
          />
          <Tool
            name="FileText"
            size={13}
            label={tr('Open file')}
            testID="open-diff-file"
            onPress={() => app.run(openFile(app, path))}
          />
        </If>
        <Tool
          name={split() ? 'Rows2' : 'Columns2'}
          size={13}
          label={split() ? tr('Unified view') : tr('Split view')}
          testID="diff-layout"
          onPress={() => split.update((v) => !v)}
        />
        <Tool
          name="ArrowUp"
          size={14}
          label={tr('Previous change')}
          onPress={() => move('previousHunk')}
        />
        <Tool
          name="ArrowDown"
          size={14}
          label={tr('Next change')}
          onPress={() => move('nextHunk')}
        />
        <Tool
          name="Ellipsis"
          size={13}
          label={tr('Diff actions')}
          testID="diff-options"
          onPress={menu}
        />
      </View>
      <If when={skipped().length}>
        <Scroll horizontal style={{ height: 30 }}>
          <View class="flex-row items-center gap-2" style={{ paddingHorizontal: 12 }}>
            <Label size={12} ink="notice">
              {tr('Inspect separately')}
            </Label>
            <Each of={skipped()}>
              {(name) => (
                <Button onPress={() => open(name())}>
                  <Label size={12} ink="focus">
                    {name()}
                  </Label>
                </Button>
              )}
            </Each>
          </View>
        </Scroll>
      </If>
      <OtherNotes app={app} notes={workspace} />
      <If when={groups().outdated.length}>
        <Scroll style={{ maxHeight: 165 }}>
          <View style={{ paddingHorizontal: 11, paddingVertical: 5 }}>
            <Label size={12} ink="notice">
              {tr('These lines changed. Earlier comments still refer to the original text.')}
            </Label>
          </View>
          <Each of={groups().outdated} key={(n) => n.id}>
            {(note) => (
              <View>
                <Label
                  lines={2}
                  size={12}
                  ink="muted-foreground"
                >{`${note().side} · ${note().code}`}</Label>
                <Note app={app} tab={tabId} id={note().id} />
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <If
        when={busy() || error()}
        else={
          <If
            when={multi}
            else={
              <If
                when={value()?.binary}
                else={
                  <DiffView
                    ref={(node) => ref.set(node)}
                    class="flex-1"
                    testID="diff-file"
                    oldValue={visible(value()?.original)}
                    newValue={visible(value()?.modified)}
                    language={language(path)}
                    layout={split() ? 'split' : 'unified'}
                    fontSize={app.prefs.device.size('editorSize')}
                    lineHeight={app.prefs.device.size('editorSize') + 5}
                    expandAll
                    softWrap={wrap()}
                    annotations={[
                      ...groups().active.map(({ id, side, line }) => ({ id, side, line })),
                      ...workspace.groups().inline
                    ]}
                    renderAnnotation={(a) =>
                      a.id.startsWith('saved:') ? (
                        <SharedNote app={app} id={a.id.slice(6)} notes={workspace} />
                      ) : (
                        <Note app={app} tab={tabId} id={a.id} workspace={workspace} />
                      )
                    }
                    renderAddAnnotation={(a) => (
                      <Tool
                        name="Plus"
                        side={18}
                        size={13}
                        label={tr('Comment on this line')}
                        onPress={() => add({ side: a.side, line: a.end })}
                      />
                    )}
                    onLineNumberPress={(e) => add(e.line)}
                    onLineSelectionChange={(e) => selected.set(e.range)}
                  />
                }
              >
                <View class="flex-1 items-center justify-center">
                  <If
                    when={value()?.image}
                    else={<Label ink="muted-foreground">{tr('Binary file changed')}</Label>}
                  >
                    <View class="flex-row flex-1">
                      <Each of={[value()?.original, value()?.modified]}>
                        {(src) => (
                          <View class="flex-1">
                            <If when={src()}>
                              <Image
                                style={{ flex: 1, objectFit: 'contain' }}
                                src={`data:${value()?.image};base64,${src()}`}
                              />
                            </If>
                          </View>
                        )}
                      </Each>
                    </View>
                  </If>
                </View>
              </If>
            }
          >
            <DiffView
              ref={(node) => ref.set(node)}
              class="flex-1"
              testID="diff-combined"
              patch={patch()}
              layout={split() ? 'split' : 'unified'}
              fontSize={14}
              lineHeight={20}
              softWrap={wrap()}
              renderFileHeader={(file) => (
                <Button
                  class="flex-row items-center bg-panel"
                  style={{ paddingHorizontal: 11, gap: 8, height: 20 }}
                  onPress={() => open(file.path)}
                >
                  <Label weight={600} size={12} grow>
                    {file.path}
                  </Label>
                  <Label ink="positive" size={11}>{`+${file.added}`}</Label>
                  <Label ink="destructive" size={11}>{`−${file.deleted}`}</Label>
                </Button>
              )}
            />
          </If>
        }
      >
        <View class="flex-1 items-center justify-center">
          <Label lines={5} ink="muted-foreground">
            {error() || tr('Loading changes…')}
          </Label>
        </View>
      </If>
    </View>
  )
}
