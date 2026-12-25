/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Text, Scroll, computed, signal, effect, token, colorScheme } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import {
  getConflictResolutions,
  type ConflictResolution
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import { errorText } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { openFile } from '../panes/files'
import { Action, Icon, Label, Tool } from '../ui/controls'
import { actionMenu, enabled } from '../settings/source/control'
import {
  parseConflicts,
  applyConflict,
  inspectConflict,
  type Choice,
  type Block
} from './conflicts'

function Code(props: { text: string; tone?: 'current' | 'incoming' | 'base' }) {
  const color = () =>
    props.tone === 'current'
      ? '#f59e0b15'
      : props.tone === 'incoming'
        ? '#3794ff20'
        : props.tone === 'base'
          ? token('muted')
          : 'transparent'
  return (
    <If when={props.text.length || props.tone}>
      <View style={{ paddingHorizontal: 17, backgroundColor: color() }}>
        <Text
          style={{
            color: token('foreground'),
            fontFamily: 'monospace',
            fontSize: 14,
            lineHeight: 19
          }}
        >
          {props.text.replace(/\r?\n$/, '') || ' '}
        </Text>
      </View>
    </If>
  )
}
function Hunk(props: {
  block: Block
  index: number
  chosen?: Choice
  choose: (choice: Choice) => void
}) {
  const choices: Choice[] = ['current', 'incoming', 'both']
  return (
    <View>
      <View
        class="flex-row items-center"
        style={{
          minHeight: 31,
          paddingHorizontal: 12,
          gap: 5,
          flexWrap: 'wrap',
          backgroundColor: colorScheme() === 'dark' ? '#ff54501c' : '#fee2e2'
        }}
      >
        <Label ink="destructive" weight={500} size={12}>{`L${props.block.line}`}</Label>
        <Each of={choices}>
          {(choice) => (
            <Button
              testID={`${choice()}-${props.index}`}
              class="flex-row items-center"
              style={{
                gap: 4,
                height: 24,
                borderRadius: 5,
                paddingHorizontal: 6,
                backgroundColor: props.chosen === choice() ? token('background') : 'transparent'
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
              onPress={() => props.choose(choice())}
            >
              <If when={props.chosen === choice()}>
                <Icon name="Check" size={12} ink="positive" />
              </If>
              <Label size={12} weight={500}>
                {choice() === 'current'
                  ? tr('Accept current')
                  : choice() === 'incoming'
                    ? tr('Accept incoming')
                    : tr('Accept both')}
              </Label>
            </Button>
          )}
        </Each>
      </View>
      <If when={!props.chosen || props.chosen !== 'incoming'}>
        <View style={{ paddingHorizontal: 17 }}>
          <Label size={11} ink="muted-foreground">
            {tr('Current · {{branch}}', { branch: props.block.ours })}
          </Label>
        </View>
        <Code text={props.block.current} tone="current" />
      </If>
      <If when={!props.chosen && props.block.base !== undefined}>
        <View style={{ paddingHorizontal: 17 }}>
          <Label size={11} ink="muted-foreground">
            {tr('Common ancestor')}
          </Label>
        </View>
        <Code text={props.block.base ?? ''} tone="base" />
      </If>
      <If when={!props.chosen || props.chosen !== 'current'}>
        <View style={{ paddingHorizontal: 17 }}>
          <Label size={11} ink="muted-foreground">
            {tr('Incoming · {{branch}}', { branch: props.block.theirs })}
          </Label>
        </View>
        <Code text={props.block.incoming} tone="incoming" />
      </If>
    </View>
  )
}

export function Conflict(props: ShellProps & { tabId: string; group: string; path: string }) {
  const { app, path, tabId } = props
  const git = app.source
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
  let previous = ''
  effect(() => {
    const id = git.current()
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
        const revision = JSON.stringify([id, identity, result.stamp, result.revision])
        if (previous !== revision) {
          reset()
        }
        previous = revision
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
    const run = () => applyConflict(app, id, state, entry, content, selection, resolution)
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
          disabled={item()?.status === 'deleted'}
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
      <If when={!item() && git.state() && !git.error()}>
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
            backgroundColor: colorScheme() === 'dark' ? '#ff545017' : '#fef2f2'
          }}
        >
          <Icon name="TriangleAlert" size={14} ink="destructive" />
          <Label grow size={12} weight={500}>
            {tr('Unresolved conflict · {{kind}}', {
              kind: item()?.conflictKind?.replaceAll('_', ' ') ?? tr('Unknown')
            })}
          </Label>
          <If when={blocks().length}>
            <Label
              size={12}
              ink="muted-foreground"
            >{`${blocks().length - missing()} / ${blocks().length}`}</Label>
            <Tool name="Undo2" label={tr('Reset choices')} onPress={reset} />
          </If>
          <If when={resolutions().includes('keep_deletion')}>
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
                    : blocks().length
                      ? tr('Apply and stage')
                      : tr('Mark as resolved')
                }
                disabled={!git.ready() || !!missing() || parsed().malformed}
                onPress={() => stage(action())}
              />
            )}
          </Each>
        </View>
        <If when={parsed().malformed || data()?.binary}>
          <View style={{ padding: 12 }}>
            <Label size={12} ink="notice" lines={3}>
              {data()?.binary
                ? tr('Review this binary file before staging it.')
                : tr('The conflict markers are incomplete. Edit and save the file before staging.')}
            </Label>
          </View>
        </If>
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
    </View>
  )
}
