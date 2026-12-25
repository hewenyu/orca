/* oxlint-disable react/jsx-no-undef -- NSH supplies Each and If. */
import { tr } from '../i18n/language'
import { signal, computed, effect, Scroll, View, keymap, cleanup, token } from 'nsh'
import { Input } from 'nsh/base'
import type { ShellProps } from '../shell/desktop'
import { Geist, Icon, Label, Row, Tool } from '../ui/controls'
import { errorText } from '../shell/catalog'

type BranchProps = ShellProps & { rebase: boolean; close: () => void }

export function Branches(props: BranchProps) {
  const { app } = props
  const git = app.source
  const query = signal('')
  const refs = signal<Awaited<ReturnType<typeof git.refs>>>([])
  const error = signal('')
  const loading = signal(true)
  const dirty = computed(() => git.changes().length > 0)
  const filtered = computed(() =>
    refs().filter(
      (item) =>
        (!props.rebase || item.remote) && item.name.toLowerCase().includes(query().toLowerCase())
    )
  )
  const create = computed(
    () =>
      !props.rebase &&
      query().trim().length > 0 &&
      !refs().some((item) => item.name === query().trim())
  )
  effect(() => {
    const id = git.current()
    if (!id) {
      return
    }
    const controller = new AbortController()
    error.set('')
    loading.set(true)
    refs.set([])
    void git
      .refs(id, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          refs.set(list)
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
  cleanup(keymap.bind('escape', () => props.close(), { when: 'always' }))
  function select(name: string, remote = false, newBranch = false) {
    const id = git.current()
    const rebase = props.rebase
    props.close()
    if (rebase) {
      app.open({
        kind: 'confirm',
        title: tr('Rebase onto {{name}}?', { name: name }),
        description: tr(
          'Replay the commits on {{branch}} on top of {{name}}. This rewrites local history.',
          { branch: git.state()?.branch ?? 'HEAD', name: name }
        ),
        action: tr('Rebase'),
        run: () => git.branch('rebase', name, id)
      })
    } else {
      app.run(
        git
          .branch(newBranch ? 'new' : remote ? 'remote' : 'local', name, id)
          .then(() => app.catalog.refresh())
      )
    }
  }
  return (
    <View
      class="bg-background"
      testID="branches"
      style={{
        position: 'absolute',
        top: 36,
        left: 12,
        right: 16,
        zIndex: 5,
        boxShadow: '0 10px 25px #00000029',
        borderRadius: 9,
        borderWidth: 1,
        borderColor: token('border'),
        maxHeight: 314,
        overflow: 'hidden'
      }}
    >
      <View
        class="flex-row items-center"
        style={{
          height: 38,
          paddingHorizontal: 9,
          gap: 7,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Icon name="Search" size={14} />
        <Input
          autoFocus
          testID="branch-query"
          placeholder={props.rebase ? tr('Select a remote base') : tr('Search branches')}
          value={query()}
          onChange={(e) => query.set(e.value)}
          style={{
            fontFamily: Geist,
            fontSize: 13,
            flex: 1,
            height: 30,
            color: token('foreground'),
            placeholderColor: token('subtle')
          }}
        />
        <Tool name="X" label={tr('Close')} size={12} side={18} onPress={props.close} />
      </View>
      <If when={dirty() && !props.rebase}>
        <View class="flex-row gap-2" style={{ padding: 10 }}>
          <Icon name="Info" size={13} />
          <Label grow lines={3} size={12} ink="muted-foreground">
            {tr('Commit or discard {{count}} changed files before switching branches.', {
              count: git.changes().length
            })}
          </Label>
        </View>
      </If>
      <If when={error() || loading() || (!filtered().length && !create())}>
        <View style={{ padding: 10 }}>
          <Label size={12} lines={3} ink={error() ? 'destructive' : 'muted-foreground'}>
            {error() || tr(loading() ? 'Loading…' : 'No matching branches')}
          </Label>
        </View>
      </If>
      <If when={create() && !loading()}>
        <Row
          testID="branch-create"
          label={tr('Create {{name}}', { name: query().trim() })}
          disabled={dirty()}
          icon="Plus"
          onPress={() => select(query().trim(), false, true)}
        />
      </If>
      <Scroll style={{ maxHeight: 189 }}>
        <Each of={filtered()} key={(ref) => JSON.stringify([ref.remote, ref.name])}>
          {(ref) => (
            <Row
              testID={`branch-${ref().name}`}
              label={ref().name}
              icon={ref().remote ? 'Cloud' : 'GitBranch'}
              shortcut={ref().name === git.state()?.branch ? '✓' : ''}
              disabled={
                !props.rebase && (dirty() || !!ref().path || ref().name === git.state()?.branch)
              }
              onPress={() => select(ref().name, ref().remote)}
            />
          )}
        </Each>
      </Scroll>
    </View>
  )
}
