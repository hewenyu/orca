/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { bind } from '../shortcuts/dispatch'
import {
  Clipboard,
  View,
  Text,
  signal,
  computed,
  effect,
  cleanup,
  untracked,
  token,
  keymap
} from 'nsh'
import { DiffView, type DiffViewRef } from 'nsh/base'
import { openExternal } from '../settings/editors'
import { Menu, type MenuItem } from 'nsh/desktop'
import { Action, Label, Tool } from '../ui/controls'
import { record } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { language } from '../panes/files'
import { Code, type FindMode } from './Code'
import { Markdown, MarkdownPreview } from './Markdown'
import { BinaryPreview, TablePreview } from './Preview'
import type { Source } from './buffers'

type Mode = 'code' | 'rich' | 'preview' | 'table' | 'compare'
type FileProps = ShellProps & { group: string; source: Source; tabId: string }
export function Document(props: FileProps) {
  const { app, source, tabId, group } = props
  const { workspace, fileId, relativePath } = source
  const doc = app.documents.acquire(source)
  const markdown = /\.(?:md|markdown|mdown)$/i.test(relativePath)
  const table = /\.(?:csv|tsv)$/i.test(relativePath)
  const mode = signal<Mode>(
    untracked(() =>
      app.goTo()?.path === fileId ? 'code' : markdown ? 'rich' : table ? 'table' : 'code'
    )
  )
  let promoted = false
  effect(() => {
    if (
      !promoted &&
      doc.dirty() &&
      app.dock.layoutFor(workspace)?.tabs.find((t) => t.id === tabId)?.isPreview
    ) {
      promoted = true
      app.run(app.dock.command('promotePreviewTab', { tabId }, workspace))
    }
  })
  const wrap = signal(app.prefs.device.flag('wrap'))
  const find = signal<FindMode>(null)
  const disk = signal<string>()
  let comparisonRef: DiffViewRef | undefined
  const comparison = signal('')
  const active = computed(
    () =>
      app.dock.group() === group &&
      app.dock.selected(group) === tabId &&
      !app.surface() &&
      !app.documents.exiting()
  )
  const focus = () => app.dock.focus(group, tabId, workspace)
  function show(value: Mode) {
    focus()
    find.set(null)
    mode.set(value)
    if (value !== 'compare') {
      disk.set(undefined)
    }
  }
  function search(next: FindMode) {
    show('code')
    find.set(next)
  }
  function reload() {
    if (doc.dirty()) {
      app.open({
        kind: 'confirm',
        title: tr('Reload from disk?'),
        description: tr('Unsaved edits in {{path}} will be lost.', { path: relativePath }),
        action: tr('Reload'),
        run: async () => {
          await doc.read(app, true)
          show('code')
        }
      })
    } else {
      app.run(doc.read(app))
    }
  }
  function save() {
    app.run(doc.save(app))
  }
  async function compare() {
    const worktree = `id:${workspace}`
    if (doc.changed() || doc.dirty() || !app.git()) {
      const data = await app.client.call('files.readPreview', { worktree, relativePath })
      if (!record(data) || data.isBinary || typeof data.content !== 'string') {
        throw new Error(tr('No text comparison available.'))
      }
      comparison.set(data.content)
      disk.set(data.content)
    } else {
      const diff = await app.client.call('git.diff', {
        worktree,
        filePath: relativePath,
        staged: false
      })
      if (!record(diff) || typeof diff.originalContent !== 'string') {
        throw new Error(tr('No text comparison available.'))
      }
      comparison.set(diff.originalContent)
      disk.set(undefined)
    }
    show('compare')
  }
  const actions = (): MenuItem[] => [
    { label: tr('Save'), disabled: !doc.dirty() || doc.saving(), onSelect: save },
    { label: tr('Find'), onSelect: () => search('find') },
    { label: tr('Replace'), disabled: source.readOnly, onSelect: () => search('replace') },
    { label: tr('Word wrap'), checked: wrap(), onSelect: () => wrap.update((v) => !v) },
    { label: tr('Compare changes'), onSelect: () => app.run(compare()) },
    { type: 'separator' },
    {
      label: tr('Open in external editor'),
      onSelect: () => app.run(openExternal(app, fileId))
    },
    {
      label: tr('Show in file manager'),
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: fileId }))
    }
  ]
  effect(() => {
    app.filesVersion()
    untracked(() => {
      void doc.read(app)
    })
  })
  effect(() => {
    if (app.goTo()?.path === fileId) {
      mode.set('code')
    }
  })
  effect(() => {
    if (!active()) {
      return
    }
    return bind(app, {
      'editor.save': save,
      'editor.navigateBack': () => app.run(app.locations.move(app, -1)),
      'editor.navigateForward': () => app.run(app.locations.move(app, 1)),
      'editor.toggleChangesView': () => (mode() === 'compare' ? show('code') : app.run(compare())),
      'editor.copyContext': () =>
        app.run(Clipboard.writeText(`${relativePath}${app.line() ? `:${app.line()}` : ''}`)),
      'editor.nextChange': () => {
        if (mode() === 'compare' && comparisonRef) {
          app.run(comparisonRef.nextHunk())
        }
      },
      'editor.previousChange': () => {
        if (mode() === 'compare' && comparisonRef) {
          app.run(comparisonRef.previousHunk())
        }
      },
      'editor.find': () => search('find'),
      'editor.markdownPreview': () => {
        if (markdown) {
          show(mode() === 'preview' ? 'code' : 'preview')
        }
      },
      'editor.toggleWordWrap': () => wrap.update((v) => !v),
      'editor.replace': () => {
        if (!source.readOnly) {
          search('replace')
        }
      }
    })
  })
  effect(() => {
    if (find() && active()) {
      return keymap.bind('escape', () => find.set(null), { when: 'always' })
    }
  })
  cleanup(() => {
    doc.abort()
    app.documents.release(fileId)
  })
  return (
    <View class="flex-1 min-h-0 bg-background" testID="document" onPressDown={focus}>
      <View
        class="flex-row items-center"
        style={{
          height: 33,
          borderBottomWidth: 1,
          borderColor: token('border'),
          paddingHorizontal: 13,
          gap: 4
        }}
      >
        <Text
          style={{
            fontSize: 12,
            fontFamily: 'monospace',
            color: token('muted-foreground'),
            flex: 1,
            minWidth: 0,
            numberOfLines: 1,
            userSelect: 'text'
          }}
        >
          {fileId}
        </Text>
        <If when={doc.dirty()}>
          <Tool
            name="Save"
            label={doc.saving() ? tr('Saving…') : tr('Save')}
            size={14}
            testID="save"
            disabled={doc.saving()}
            onPress={save}
          />
        </If>
        <Tool
          name="RefreshCw"
          label={tr('Reload')}
          size={13}
          testID="reload"
          disabled={doc.saving()}
          onPress={reload}
        />
        <If when={doc.format() === 'text'}>
          <View
            class="flex-row items-center"
            style={{
              height: 23,
              borderWidth: 1,
              borderColor: token('border'),
              borderRadius: 7,
              overflow: 'hidden'
            }}
          >
            <Tool
              name={markdown ? 'Code' : 'FileText'}
              size={13}
              side={24}
              label={tr('Source')}
              testID="source-mode"
              active={mode() === 'code'}
              onPress={() => show('code')}
            />
            <If when={markdown}>
              <Tool
                name="Pencil"
                size={13}
                side={24}
                label={tr('Rich text')}
                testID="rich-mode"
                active={mode() === 'rich'}
                onPress={() => show('rich')}
              />
              <Tool
                name="Eye"
                size={13}
                side={24}
                label={tr('Preview')}
                testID="preview-mode"
                active={mode() === 'preview'}
                onPress={() => show('preview')}
              />
            </If>
            <If when={table}>
              <Tool
                name="Table"
                size={13}
                side={24}
                label={tr('Table')}
                active={mode() === 'table'}
                onPress={() => show('table')}
              />
            </If>
            <Tool
              name="GitCompareArrows"
              size={13}
              side={24}
              label={tr('Compare changes')}
              testID="compare"
              active={mode() === 'compare'}
              onPress={() => app.run(compare())}
            />
          </View>
        </If>
        <Tool
          name="Ellipsis"
          size={13}
          side={22}
          label={tr('Editor options')}
          testID="editor-options"
          onPress={() => app.run(Menu.popup(actions()))}
        />
      </View>
      <If when={doc.failure()}>
        <View style={{ padding: 7 }}>
          <Label size={12} lines={3} ink="destructive">
            {doc.failure()}
          </Label>
        </View>
      </If>
      <If when={doc.changed()}>
        <View
          class="flex-row items-center bg-panel gap-2"
          testID="disk-conflict"
          style={{ padding: 7 }}
        >
          <Label grow size={12} ink="notice" lines={2}>
            {tr('File changed on disk')}
          </Label>
          <If
            when={mode() === 'compare' && disk() !== undefined}
            else={
              <Action
                label={tr('Compare')}
                testID="compare-disk"
                onPress={() => app.run(compare())}
              />
            }
          >
            <Action
              label={tr('Keep my edits')}
              testID="keep-edits"
              onPress={() => {
                const value = disk()
                if (value !== undefined) {
                  doc.keep(value)
                  show('code')
                }
              }}
            />
          </If>
          <Action label={tr('Reload')} onPress={reload} />
        </View>
      </If>
      <If
        when={!doc.loading() && doc.ready()}
        else={
          <View class="flex-1 items-center justify-center">
            <Label ink="muted-foreground">
              {doc.loading() ? tr('Loading…') : tr('File unavailable')}
            </Label>
          </View>
        }
      >
        <If when={doc.format() === 'text'} else={<BinaryPreview app={app} doc={doc} />}>
          <If when={mode() === 'code'}>
            <Code app={app} doc={doc} group={group} find={find} wrap={wrap()} edit={focus} />
          </If>
          <If when={mode() === 'rich'}>
            <Each of={[app.shortcuts.snapshot()?.generation ?? 0]} key={(generation) => generation}>
              {() => <Markdown app={app} doc={doc} focus={focus} />}
            </Each>
          </If>
          <If when={mode() === 'preview'}>
            <MarkdownPreview value={doc.text()} />
          </If>
          <If when={mode() === 'table'}>
            <TablePreview
              value={doc.text()}
              delimiter={/\.tsv$/i.test(relativePath) ? '\t' : ','}
            />
          </If>
          <If when={mode() === 'compare'}>
            <DiffView
              class="flex-1"
              ref={(node) => {
                comparisonRef = node
              }}
              testID="editor-diff"
              oldValue={comparison()}
              newValue={doc.text()}
              language={language(relativePath)}
              layout="split"
              fontSize={13}
              lineHeight={19}
            />
          </If>
        </If>
      </If>
    </View>
  )
}
