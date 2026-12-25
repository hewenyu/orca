/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Text, Scroll, Clipboard, signal, computed, effect, token } from 'nsh'
import { Button } from 'nsh/base'
import type { GitHistoryItem } from '../../../src/shared/git/history/git-history-types'
import type { GitBranchChangeEntry } from '../../../src/shared/git/diff/git-diff-compare-types'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { Label, Icon } from '../ui/controls'
import { commitChanges, commitDiff } from './tabs'
import { commitAction } from './history'
export function commitDate(item: GitHistoryItem) {
  return item.timestamp ? new Date(item.timestamp).toLocaleString() : ''
}

export function CommitDetails(props: ShellProps & { item: GitHistoryItem }) {
  const { app } = props
  const git = app.source
  const files = signal<GitBranchChangeEntry[]>([])
  const error = signal('')
  const loading = signal(false)
  const id = computed(() => props.item.id)
  const actions = [
    { name: 'Check out commit', method: 'checkout' },
    { name: 'Create branch here', method: 'createBranch' },
    { name: 'Cherry-pick', method: 'cherryPick' },
    { name: 'Revert', method: 'revert' }
  ] as const
  effect(() => {
    const tree = git.current()
    if (!tree) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    error.set('')
    files.set([])
    loading.set(true)
    void commitChanges(app, tree, id(), signal)
      .then((result) => {
        if (!signal.aborted) {
          files.set(result.entries)
        }
      })
      .catch((e) => {
        if (!signal.aborted) {
          error.set(errorText(e))
        }
      })
      .finally(() => {
        if (!signal.aborted) {
          loading.set(false)
        }
      })
    return () => controller.abort()
  })
  function open(path?: string) {
    app.run(commitDiff(app, props.item.id, props.item.subject, path))
  }
  return (
    <Scroll class="flex-1 min-h-0" testID="commit-detail">
      <View style={{ padding: 16, gap: 11, borderBottomWidth: 1, borderColor: token('border') }}>
        <Label size={14} lines={4} weight={600}>
          {props.item.subject}
        </Label>
        <View class="flex-row" style={{ flexWrap: 'wrap', gap: 5 }}>
          <Button
            testID="commit-diff"
            class="flex-row items-center"
            disabled={!files().length}
            style={{
              height: 24,
              gap: 4,
              paddingHorizontal: 7,
              borderWidth: 1,
              borderColor: token('border'),
              borderRadius: 7
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
            onPress={() => open()}
          >
            <Icon name="FileDiff" size={13} ink="foreground" />
            <Label size={12} weight={500}>
              {tr('Open diff')}
            </Label>
          </Button>
          <Each of={actions} key={(a) => a.method}>
            {(action) => (
              <Button
                testID={`history-${action().method}`}
                disabled={
                  !git.ready() ||
                  ((action().method === 'cherryPick' || action().method === 'revert') &&
                    props.item.parentIds.length > 1)
                }
                style={{
                  height: 24,
                  paddingHorizontal: 7,
                  borderWidth: 1,
                  borderColor: token('border'),
                  borderRadius: 7,
                  justifyContent: 'center'
                }}
                hoverStyle={{ backgroundColor: token('hover') }}
                onPress={() => commitAction(app, props.item, action().method)}
              >
                <Label size={12} weight={500}>
                  {tr(action().name)}
                </Label>
              </Button>
            )}
          </Each>
        </View>
        <View>
          <Label size={12} lines={2} ink="muted-foreground">
            {[props.item.author, props.item.authorEmail && `<${props.item.authorEmail}>`]
              .filter(Boolean)
              .join(' ')}
          </Label>
          <Label size={12} ink="muted-foreground">
            {commitDate(props.item)}
          </Label>
        </View>
        <Button
          accessibilityLabel={tr('Copy commit hash')}
          onPress={() => app.run(Clipboard.writeText(props.item.id))}
        >
          <Text
            style={{
              fontFamily: 'monospace',
              fontSize: 11,
              lineHeight: 16,
              color: token('foreground')
            }}
          >
            {props.item.id}
          </Text>
        </Button>
        <If when={props.item.message !== props.item.subject}>
          <Label size={12} lines={30}>
            {props.item.message.slice(props.item.subject.length).trim()}
          </Label>
        </If>
      </View>
      <View style={{ paddingVertical: 9, paddingHorizontal: 16 }}>
        <Label weight={600} ink="muted-foreground" size={11}>
          {tr('FILES')}
        </Label>
        <If when={loading() || error() || !files().length}>
          <Label size={12} lines={3} ink={error() ? 'destructive' : 'muted-foreground'}>
            {error() || tr(loading() ? 'Loading…' : 'No changed files')}
          </Label>
        </If>
      </View>
      <Each of={files()} key={(file) => file.path}>
        {(file) => (
          <Button
            class="flex-row items-center"
            testID={`commit-file-${file().path}`}
            style={{ height: 24, paddingHorizontal: 16, gap: 5 }}
            hoverStyle={{ backgroundColor: token('hover') }}
            onPress={() => open(file().path)}
          >
            <Icon
              name="FileText"
              size={13}
              ink={
                file().status === 'deleted'
                  ? 'destructive'
                  : file().status === 'added'
                    ? 'positive'
                    : 'notice'
              }
            />
            <Label size={12}>{file().path.split('/').pop()}</Label>
            <Label grow size={11} ink="muted-foreground">
              {file().path.split('/').slice(0, -1).join('/')}
            </Label>
            <Label ink="positive" size={11}>{`+${file().added ?? 0}`}</Label>
            <Label ink="destructive" size={11}>{`−${file().removed ?? 0}`}</Label>
            <Label size={11}>{file().status[0].toUpperCase()}</Label>
          </Button>
        )}
      </Each>
    </Scroll>
  )
}
