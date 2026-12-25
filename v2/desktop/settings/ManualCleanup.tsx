/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, Scroll, signal, token, windowSize, cleanup } from 'nsh'
import { Button, Input } from 'nsh/base'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { errorText, record } from '../shell/catalog'
import { Action, Icon, Label, Tool, Geist } from '../ui/controls'
import { pendingWorkspaces } from './protect'
import { Pick } from './controls'
import { activityTime, presets, reviewCleanup, rowDetails, scanTime } from './review-cleanup'

type Model = ReturnType<typeof reviewCleanup>
type Control = { model: Model }
function Filters(props: Control) {
  const m = props.model
  return (
    <>
      <View class="flex-row items-center gap-1" style={{ flexWrap: 'wrap' }}>
        <Each of={presets}>
          {(preset) => (
            <Button
              testID={`clean-filter-${preset()}`}
              onPress={() => m.preset.set(preset())}
              class="flex-row items-center gap-2"
              style={{
                paddingHorizontal: 11,
                height: 28,
                borderRadius: 15,
                backgroundColor: token(m.preset() === preset() ? 'primary' : 'muted')
              }}
            >
              <Label
                size={12}
                weight={500}
                ink={m.preset() === preset() ? 'primary-foreground' : 'foreground'}
              >
                {tr(preset())}
              </Label>
              <Label
                size={12}
                ink={m.preset() === preset() ? 'primary-foreground' : 'muted-foreground'}
              >
                {m.matched().filter((r) => r.filters.includes(preset())).length}
              </Label>
            </Button>
          )}
        </Each>
      </View>
      <View class="flex-row gap-2 items-center">
        <Input
          placeholder={tr('Search workspaces')}
          value={m.query()}
          onChange={(e) => m.query.set(e.value)}
          testID="cleanup-search"
          style={{
            flex: 1,
            height: 30,
            fontFamily: Geist,
            fontSize: 13,
            paddingHorizontal: 9,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: token('border'),
            backgroundColor: token('muted'),
            color: token('foreground'),
            placeholderColor: token('muted-foreground')
          }}
        />
        <Pick
          id="cleanup-sort"
          choices={[
            { value: 'oldest', label: 'Oldest first' },
            { value: 'newest', label: 'Newest first' }
          ]}
          value={m.order()}
          change={(v) => m.order.set(v)}
        />
      </View>
    </>
  )
}

function Items(props: ShellProps & Control) {
  const { model: m, app } = props
  const limit = signal(80)
  const rows = () => (m.confirming() ? m.chosen() : m.visible())
  return (
    <Scroll style={{ flex: 1 }}>
      <Each of={rows().slice(0, limit())} key={(item) => item.id}>
        {(item) => (
          <Button
            testID={`clean-item-${item().name}`}
            accessibilityLabel={`${item().repo} / ${item().name}`}
            disabled={!item().review || m.confirming() || m.busy()}
            style={{
              paddingHorizontal: 6,
              minHeight: 38,
              borderRadius: 7,
              justifyContent: 'center',
              gap: 3,
              backgroundColor: token(m.selected().has(item().id) ? 'selected' : 'panel')
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
            onPress={() => m.toggle([item()], !m.selected().has(item().id))}
          >
            <View class="flex-row items-center gap-2">
              <Icon
                name={
                  !item().review ? 'Lock' : m.selected().has(item().id) ? 'SquareCheck' : 'Square'
                }
                size={16}
              />
              <Label size={13} weight={500}>
                {item().name}
              </Label>
              <Label size={12} grow ink="muted-foreground">
                {item().repo}
              </Label>
              <View style={{ maxWidth: '44%' }}>
                <Label size={11.5} ink="muted-foreground" lines={3}>
                  {rowDetails(item())}
                </Label>
              </View>
              <Label size={12} ink="muted-foreground">
                {activityTime(item().time, app.clock())}
              </Label>
            </View>
            <If when={m.confirming()}>
              <Label size={12} ink="muted-foreground" lines={5}>
                {item().review?.path}
              </Label>
            </If>
          </Button>
        )}
      </Each>
      <If when={rows().length > limit()}>
        <Action label={tr('Show more')} onPress={() => limit.update((n) => n + 80)} />
      </If>
      <If when={!m.busy() && !rows().length && !m.error()}>
        <Label ink="muted-foreground">{tr('No results')}</Label>
      </If>
    </Scroll>
  )
}

function Header(props: Control & ShellProps) {
  const { model: m, app } = props
  return (
    <View class="flex-row items-center gap-2">
      <If when={!m.confirming()}>
        <Tool
          name={m.all() ? 'SquareCheck' : 'Square'}
          side={20}
          size={16}
          label={tr('Select all {{count}}', { count: m.eligible().length })}
          testID="cleanup-all"
          disabled={!m.eligible().length || m.busy()}
          onPress={() => m.toggle(m.eligible(), !m.all())}
        />
      </If>
      <Label size={14} weight={600} lines={2}>
        {m.confirming()
          ? tr('Delete {{count}} workspaces?', { count: m.chosen().length })
          : tr('Review workspaces')}
      </Label>
      <Label ink="muted-foreground" size={12} grow>
        {!m.confirming() && !m.busy() && m.scanned() ? scanTime(m.scanned(), app.clock()) : ''}
      </Label>
      <If when={!m.confirming()}>
        <Label ink="muted-foreground" size={12}>
          {m.busy()
            ? tr('Checking workspaces…')
            : tr('{{count}} shown', { count: m.visible().length })}
        </Label>
        <Tool
          name="RefreshCw"
          label={tr('Refresh')}
          testID="cleanup-refresh"
          disabled={m.busy()}
          onPress={() => void m.reload()}
        />
      </If>
      <Tool
        name="X"
        label={tr('Close')}
        testID="close-surface"
        disabled={app.busy()}
        onPress={() => app.surface.set(null)}
      />
    </View>
  )
}

function ConfirmFooter(props: ShellProps & Control & { remove: () => void }) {
  const armed = signal(false)
  const timer = setTimeout(() => armed.set(true), 650)
  cleanup(() => clearTimeout(timer))
  return (
    <View class="flex-row items-center gap-3">
      <Action
        danger
        testID="confirm"
        label={tr('Delete permanently')}
        disabled={!armed() || props.app.busy()}
        onPress={() => {
          if (armed()) {
            props.remove()
          }
        }}
      />
      <Label grow ink="muted-foreground" size={12}>
        {tr('{{count}} selected', { count: props.model.chosen().length })}
      </Label>
      <Action
        label={tr('Back')}
        testID="cleanup-back"
        disabled={props.app.busy()}
        onPress={() => {
          if (armed()) {
            props.model.confirming.set(false)
          }
        }}
      />
    </View>
  )
}

export function Cleanup(props: ShellProps) {
  const { app } = props
  const m = reviewCleanup(app)
  const count = () => m.chosen().length
  const status = m.status
  async function submit() {
    const selected = m.chosen()
    if (!selected.length || app.busy() || m.busy()) {
      return
    }
    if (!m.confirming()) {
      return
    }
    app.busy.set(true)
    let done = 0
    try {
      for (const item of selected) {
        const { review } = item
        const id = item.id
        const tree = app.catalog.worktrees().find((row) => row.id === id)
        if (
          !review ||
          !tree ||
          tree.instanceId !== review.instanceId ||
          tree.isMainWorktree ||
          tree.isPinned ||
          app.catalog.activeId() === id ||
          pendingWorkspaces(app).has(id)
        ) {
          throw new Error(tr('The workspace is in use or protected. Check it before deleting.'))
        }
        status.set(tr('{{done}} of {{total}} deleted', { done, total: selected.length }))
        const result = await app.client.call('workspaceCleanup.removeReviewed', review, 120000)
        if (!record(result) || result.removed !== true) {
          throw new Error(tr("Couldn't confirm this was deleted. Refresh to check."))
        }
        done++
      }
      await app.catalog.refresh()
      app.surface.set(null)
      app.toast(tr('{{done}} of {{total}} deleted', { done, total: selected.length }))
    } catch (e) {
      m.confirming.set(false)
      m.selected.set(new Set())
      await m.reload()
      status.set(
        `${tr('{{done}} of {{total}} deleted', { done, total: selected.length })} · ${selected[done]?.name ?? ''} ${errorText(e)}`
      )
    } finally {
      app.busy.set(false)
    }
  }
  return (
    <View
      class="bg-panel"
      style={{
        width: Math.min(640, windowSize().width - 40),
        height: Math.min(720, windowSize().height - 40),
        gap: 11,
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: token('border'),
        boxShadow: '0 18px 60px #00000038'
      }}
    >
      <Header app={app} model={m} />
      <If when={m.confirming()} else={<Filters model={m} />}>
        <Label lines={5}>
          {tr('This closes its sessions and deletes the checkout. The Git branch is kept.')}
        </Label>
      </If>
      <Items app={app} model={m} />
      <If when={m.error() || status()}>
        <Label lines={5} ink={app.busy() ? 'muted-foreground' : 'destructive'}>
          {m.error() || status()}
        </Label>
      </If>
      <If
        when={!m.confirming()}
        else={<ConfirmFooter app={app} model={m} remove={() => void submit()} />}
      >
        <View class="flex-row items-center gap-3">
          <Label size={12} grow ink="muted-foreground" lines={2}>
            {m.data().hidden ? tr("{{count}} can't be deleted", { count: m.data().hidden }) : ''}
          </Label>
          <If when={count() > 0}>
            <Label size={12} ink="muted-foreground">
              {tr('{{count}} selected', { count: count() })}
            </Label>
          </If>
          <Action
            variant="ghost"
            label={tr('Close')}
            disabled={app.busy()}
            testID="cleanup-close"
            onPress={() => app.surface.set(null)}
          />
          <Action
            danger
            label={count() ? tr('Delete {{count}}', { count: count() }) : tr('Delete')}
            testID="cleanup-review"
            disabled={app.busy() || m.busy() || !count()}
            onPress={() => m.confirming.set(true)}
          />
        </View>
      </If>
    </View>
  )
}
