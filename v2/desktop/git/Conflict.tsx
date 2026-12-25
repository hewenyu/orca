/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { hasGitConflictMarkers } from '../../../src/shared/git/diff/conflict-markers'
import { tr } from '../i18n/language'
import { Clipboard, View, Text, Scroll, computed, signal, effect, token } from 'nsh'
import { Editor } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import {
  getConflictResolutions,
  type ConflictResolution
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import { errorText } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { editorTokens } from '../editor/code-colors'
import { editorAppearance } from '../editor/appearance'
import { language, openFile } from '../panes/files'
import { Action, Icon, Label, Tool } from '../ui/controls'
import { actionMenu, enabled } from '../settings/source/control'
import {
  parseConflicts,
  applyConflict,
  resolveText,
  inspectConflict,
  type Choice
} from './conflicts'

import { Code, Hunk } from './ConflictHunk'
export function Conflict(props: ShellProps & { tabId: string; group: string; path: string }) {
  const { app, path, tabId } = props
  const git = app.source
  const colors = editorAppearance(app)
  const syntax = computed(() =>
    colors().inverse ? editorTokens(result()?.text ?? '', language(path), colors().activeLine) : []
  )
  const item = computed(() =>
    git.changes().find((c) => c.path === path && c.conflictStatus === 'unresolved')
  )
  const data = signal<Awaited<ReturnType<typeof inspectConflict>>>()
  const error = signal('')
  const choices = signal<Record<number, Choice>>({})
  const parsed = computed(() => parseConflicts(data()?.text ?? ''))
  const blocks = computed(() =>
    parsed().blocks.map((h, i, a) => ({
      ...h,
      before: data()?.text.slice(a[i - 1]?.end ?? 0, h.at) ?? ''
    }))
  )
  const missing = computed(() => blocks().filter((h) => !choices()[h.at]).length)
  const resolutions = computed(() => (item() ? getConflictResolutions(item()!) : []))
  const reset = () => choices.set({})
  const actions = computed(() => resolutions().filter((r) => r !== 'keep_deletion'))
  const revision = signal('')
  const result = computed(() => app.reviews.result(tabId))
  const stale = () => !!result() && (!data() || !item() || revision() !== result()?.revision)
  const incomplete = computed(() => {
    const draft = result()
    if (!draft) {
      return !!missing() || parsed().malformed
    }
    return hasGitConflictMarkers(draft.text)
  })
  function editResult() {
    const original = data()
    if (!original || original.binary || !original.stamp || result()) {
      return
    }
    const initial = resolveText(original.text, choices(), true)
    app.reviews.setResult(tabId, { revision: revision(), path, initial, text: initial })
  }
  function discard() {
    if (!app.reviews.dirty(tabId)) {
      app.reviews.setResult(tabId)
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Discard edited merge result?'),
      description: tr('Return to the conflict choices without changing the file on disk.'),
      action: tr('Discard edits'),
      async run() {
        app.reviews.setResult(tabId)
      }
    })
  }
  effect(() => {
    const id = git.current()
    app.filesVersion()
    const entry = item()
    const identity = git.state()?.identity
    if (!id || !entry) {
      data.set(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void inspectConflict(app, id, entry, signal)
      .then((result) => {
        if (signal.aborted) {
          return
        }
        const observed = JSON.stringify([id, identity, path, result.stamp, result.revision])
        if (revision() !== observed) {
          reset()
          revision.set(observed)
        }
        data.set(result)
        error.set('')
      })
      .catch((e) => {
        if (!signal.aborted) {
          error.set(errorText(e))
          data.set(undefined)
        }
      })
    return () => controller.abort()
  })
  function stage(resolution: ConflictResolution) {
    const id = git.current()
    const state = git.state()
    const entry = item()
    const content = data()
    const selection = choices()
    if (!id || !state || !entry || !content) {
      return
    }
    const draft = result()
    if (stale() || (draft && (resolution === 'keep_deletion' || incomplete()))) {
      return
    }
    async function run() {
      if (!id || !state || !entry || !content || result() !== draft) {
        return
      }
      await app.reviews.apply(tabId, () =>
        applyConflict(app, id, state, entry, content, selection, resolution, draft?.text)
      )
      if (draft && result() === draft) {
        app.reviews.setResult(tabId)
      }
    }
    if (resolution === 'keep_deletion' || content.binary) {
      app.open({
        kind: 'confirm',
        title: resolution === 'keep_deletion' ? tr('Keep deletion?') : tr('Stage binary file?'),
        description:
          resolution === 'keep_deletion'
            ? content.stamp
              ? tr('Move {{path}} to Trash and stage its deletion.', { path: path })
              : tr('Stage the deletion of {{path}}.', { path: path })
            : tr('Resolve using the current binary content of {{path}}.', { path: path }),
        action: resolution === 'keep_deletion' ? tr('Keep deletion') : tr('Stage file'),
        run
      })
    } else {
      app.run(run())
    }
  }
  return (
    <View
      class="flex-1 min-h-0 bg-background"
      testID="conflict"
      onPressDown={() => app.dock.focus(props.group, tabId)}
    >
      <View
        class="flex-row items-center"
        style={{
          height: 34,
          paddingHorizontal: 12,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Text
          style={{
            fontFamily: 'monospace',
            fontSize: 12,
            numberOfLines: 1,
            color: token('muted-foreground'),
            flex: 1
          }}
        >{`${app.catalog.active()?.path}/${path}`}</Text>
        <Tool name="RefreshCw" label={tr('Refresh conflict')} onPress={git.refresh} />
        <Tool
          name="Pencil"
          label={tr('Edit manually')}
          testID="conflict-manual"
          disabled={!!result() || item()?.status === 'deleted'}
          onPress={() => app.run(openFile(app, path, blocks()[0]?.line))}
        />
        <If when={enabled(app)}>
          <Tool
            name="Sparkles"
            label={tr('Ask an agent')}
            onPress={() =>
              app.run(
                Menu.popup(
                  actionMenu(
                    app,
                    'resolveConflicts',
                    `Review the merge conflict in ${path} and propose a resolution.`
                  )
                )
              )
            }
          />
        </If>
      </View>
      <If when={!result() && !item() && git.state() && !git.error()}>
        <View class="flex-1 items-center justify-center gap-2" testID="resolved-conflict">
          <Icon name="CircleCheck" size={21} ink="positive" />
          <Label>{tr('This file has no unresolved conflicts.')}</Label>
        </View>
      </If>
      <If when={error() || git.error()}>
        <View style={{ padding: 14 }}>
          <Label ink="destructive" lines={4}>
            {error() || git.error()}
          </Label>
        </View>
      </If>
      <If when={item() && data()}>
        <View
          class="flex-row items-center"
          style={{
            minHeight: 42,
            paddingHorizontal: 12,
            paddingVertical: 5,
            gap: 6,
            flexWrap: 'wrap',
            backgroundColor: token('diff-removed-background')
          }}
        >
          <Icon name="TriangleAlert" size={14} ink="destructive" />
          <Label grow size={12} weight={500}>
            {tr('Unresolved conflict · {{kind}}', {
              kind: item()?.conflictKind?.replaceAll('_', ' ') ?? tr('Unknown')
            })}
          </Label>
          <If when={!result() && data()?.stamp && !data()?.binary}>
            <Action label={tr('Edit result')} testID="edit-result" onPress={editResult} />
          </If>
          <If when={!result() && blocks().length}>
            <Label
              size={12}
              ink="muted-foreground"
            >{`${blocks().length - missing()} / ${blocks().length}`}</Label>
            <Tool name="Undo2" label={tr('Reset choices')} onPress={reset} />
          </If>
          <If when={!result() && resolutions().includes('keep_deletion')}>
            <Action
              danger
              testID="keep-deletion"
              label={tr('Keep deletion')}
              disabled={!git.ready()}
              onPress={() => stage('keep_deletion')}
            />
          </If>
          <Each of={actions()}>
            {(action) => (
              <Action
                primary
                testID="resolve-file"
                label={
                  action() === 'keep_file'
                    ? tr('Keep file')
                    : blocks().length || result()
                      ? tr('Apply and stage')
                      : tr('Mark as resolved')
                }
                disabled={!git.ready() || stale() || incomplete()}
                onPress={() => stage(action())}
              />
            )}
          </Each>
        </View>
        <If when={!result() && (parsed().malformed || data()?.binary)}>
          <View style={{ padding: 12 }}>
            <Label size={12} ink="notice" lines={3}>
              {data()?.binary
                ? tr('Review this binary file before staging it.')
                : tr('The conflict markers are incomplete. Edit and save the file before staging.')}
            </Label>
          </View>
        </If>
        <If when={!result()}>
          <Scroll class="flex-1 min-h-0" style={{ paddingVertical: 6 }}>
            <Each of={blocks()} key={(b) => b.at}>
              {(h, index) => (
                <View>
                  <Code text={h().before} />
                  <Hunk
                    block={h()}
                    index={index()}
                    chosen={choices()[h().at]}
                    choose={(choice) => choices.update((all) => ({ ...all, [h().at]: choice }))}
                  />
                </View>
              )}
            </Each>
            <Code text={data()?.text.slice(blocks().at(-1)?.end ?? 0) ?? ''} />
          </Scroll>
        </If>
      </If>
      <If when={result()}>
        {(draft) => (
          <View class="flex-1 min-h-0">
            <View
              class="flex-row items-center"
              style={{ paddingHorizontal: 12, paddingVertical: 5, gap: 6 }}
            >
              <Label
                weight={500}
                size={12}
                grow
                lines={3}
                ink={stale() || incomplete() ? 'notice' : 'foreground'}
              >
                {stale()
                  ? tr(
                      'The file changed on disk. Copy your edits before returning to the current conflict.'
                    )
                  : incomplete()
                    ? tr('Remove all conflict markers before staging.')
                    : tr('Merge result')}
              </Label>
              <Tool
                name="Copy"
                label={tr('Copy result')}
                onPress={() => app.run(Clipboard.writeText(draft().text))}
              />
              <Action
                label={tr('Back to choices')}
                testID="discard-result"
                onPress={discard}
                disabled={!!git.pending()}
              />
            </View>
            <Editor
              ref={(editor) => {
                if (
                  app.dock.group() === props.group &&
                  !app.surface() &&
                  !app.naming() &&
                  !app.filesSearchVisible()
                ) {
                  editor.focus()
                }
              }}
              testID="merge-result"
              class="flex-1"
              accessibilityLabel={tr('Merge result')}
              readOnly={stale() || !!git.pending()}
              value={draft().text}
              language={language(path)}
              lineNumbers
              softWrap
              highlighting={!colors().inverse}
              decorations={syntax()}
              styles={colors().code}
              fontSize={app.prefs.device.size('editorSize')}
              lineHeight={app.prefs.device.size('editorSize') + 5}
              onChange={(e) => {
                if (!stale() && !git.pending()) {
                  app.reviews.setResult(tabId, { ...draft(), text: e.value })
                }
              }}
            />
          </View>
        )}
      </If>
    </View>
  )
}
