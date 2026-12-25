/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../../i18n/language'
import { Clipboard, Scroll, View, computed, effect } from 'nsh'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../../../src/shared/agent-session/identity/orca-session-address'
import type { WorkerDockEntry } from '../../../../src/shared/orchestration/dock/worker-dock'
import { Label, Action, Tool, Row } from '../../ui/controls'
import { Formatted } from '../Formatted'
import { visit } from '../links'
import type { ChatProps } from '../session'
import { TaskRow, WorkerChip, WorkerRow } from './WorkerCard'
import { openParty } from './navigate'
import { background, taskLabel, type Background } from './background'

function BackgroundDetails(props: ChatProps & { tasks: Background }) {
  const { tasks, chat } = props
  const { app } = chat
  return (
    <If when={tasks.active()}>
      {(row) => (
        <View style={{ gap: 6, paddingHorizontal: 5 }}>
          <View class="flex-row items-center" style={{ gap: 4 }}>
            <Tool name="ArrowLeft" label={tr('All tasks')} onPress={tasks.clear} />
            <Label grow weight={500}>
              {row().name}
            </Label>
            <Label size={11} ink="muted-foreground">
              {taskLabel(row().state)}
            </Label>
          </View>
          <If when={row().tokens}>
            <Label size={11} ink="muted-foreground">
              {tr('{{count}} tokens', { count: row().tokens ?? 0 })}
            </Label>
          </If>
          <If when={row().description && !tasks.exact()}>
            <Label size={12} lines={0}>
              {row().description}
            </Label>
          </If>
          <If when={tasks.exact()}>
            <Scroll testID="worker-command" style={{ maxHeight: 148 }}>
              <View selectable>
                <Label mono size={12} lines={0}>
                  {tasks.exact()}
                </Label>
              </View>
            </Scroll>
            <Action label={tr('Copy command')} onPress={() => app.run(tasks.copy())} />
          </If>
          <If when={row().progress}>
            <Label size={12} lines={12} ink="muted-foreground">
              {row().progress}
            </Label>
          </If>
          <If when={row().stoppable}>
            <Action
              disabled={!!tasks.stopping() || !chat.ready()}
              label={tr('Stop task')}
              onPress={() => {
                const pressed = row()
                chat.workers.close()
                tasks.stop(pressed)
              }}
            />
          </If>
        </View>
      )}
    </If>
  )
}
function Result(props: ChatProps) {
  const { chat } = props
  const { workers, app } = chat
  return (
    <If when={workers.result()}>
      {(result) => (
        <View style={{ gap: 7, paddingHorizontal: 4 }}>
          <View class="flex-row items-center" style={{ gap: 4 }}>
            <Tool name="ArrowLeft" label={tr('Worker list')} onPress={workers.back} />
            <Label grow weight={500}>
              {result().name}
            </Label>
            <Label size={11} ink="destructive">
              {result().outcome}
            </Label>
            <If when={result().body}>
              <Tool
                name="Copy"
                label={tr('Copy result')}
                onPress={() => app.run(Clipboard.writeText(result().body))}
              />
            </If>
          </View>
          <Label size={12} ink="muted-foreground" lines={3}>
            {result().title}
          </Label>
          <If
            when={result().report !== false}
            else={
              <Label size={12} lines={0}>
                {result().body}
              </Label>
            }
          >
            <Formatted
              text={result().body}
              run={app.run}
              onLink={(url) => app.run(visit(chat, url))}
            />
          </If>
        </View>
      )}
    </If>
  )
}

export function WorkerDock(props: ChatProps) {
  const { chat } = props
  const { workers, app } = chat
  const { feed } = workers
  const tasks = background(chat)
  const others = computed(() =>
    (feed.snapshot()?.elsewhere ?? []).filter((item) => item.running > 0)
  )
  const error = () => feed.dockError() || feed.promptError()
  const questions = computed(
    () =>
      new Map(
        feed.pending().map(({ approval }) => [approval.worker.dispatchId, approval.summary.title])
      )
  )
  const totals = computed(() => {
    const counts = { workers: 0, agents: 0, commands: 0, running: 0 }
    for (const item of feed.snapshot()?.identities ?? []) {
      if (item.kind === 'agent') {
        counts.agents++
      } else if ((item.kind ?? 'worker') === 'worker') {
        counts.workers++
      } else {
        counts.commands++
      }
      if (['starting', 'running', 'stopping'].includes(item.state)) {
        counts.running++
      }
    }
    for (const row of tasks.rows()) {
      if (row.kind === 'agent') {
        counts.agents++
      } else {
        counts.commands++
      }
    }
    return counts
  })
  const attention = () => Math.max(feed.attention(), questions().size)
  const elsewhere = () => others().reduce((sum, row) => sum + row.running, 0)
  const chip = computed(() => {
    const { workers, agents, commands, running } = totals()
    const counts = [
      workers && tr('{{count}} workers', { count: workers }),
      agents && tr('{{count}} subagents', { count: agents }),
      commands &&
        tr(workers || agents ? '{{count}} commands' : '{{count}} background commands', {
          count: commands
        })
    ].filter(Boolean)
    if (!counts.length) {
      if (elsewhere()) {
        return tr('{{count}} in other chats', { count: elsewhere() })
      }
      if (tasks.view().incomplete || tasks.view().isMonitoring) {
        return tr('Background tasks')
      }
      if (error()) {
        return tr('Worker updates unavailable.')
      }
      if (!attention()) {
        return tr('Recent worker decisions')
      }
    }
    if (attention()) {
      const needs = tr('{{count}} needs you', { count: attention() })
      if (workers + agents + commands === attention()) {
        return needs
      }
      return [needs, ...counts].join(' · ')
    }
    return running && counts.length === 1
      ? tr('{{count}} running', { count: running })
      : counts.join(' · ')
  })
  const visible = () =>
    !!(
      feed.entries().length ||
      questions().size ||
      feed.receipts().length ||
      others().length ||
      tasks.rows().length ||
      tasks.view().incomplete ||
      tasks.view().isMonitoring ||
      error()
    )
  effect(() => {
    if (!visible() && feed.expanded()) {
      workers.close()
    }
  })
  function stop(row: WorkerDockEntry) {
    workers.close()
    workers.stop(row)
  }
  function openSession(sessionId: string) {
    if (isOrcaSessionId(sessionId)) {
      workers.close()
      app.run(openParty(app, formatOrcaSessionAddress(sessionId)))
    }
  }
  return (
    <If when={visible()}>
      <View class="items-center">
        <WorkerChip
          label={chip()}
          attention={attention() > 0 || !!error()}
          expanded={feed.expanded()}
          change={(open) => (open ? feed.expanded.set(true) : workers.close())}
        >
          <Scroll style={{ maxHeight: 270 }} testID="worker-list">
            <If when={!workers.result() && !tasks.active()}>
              <View>
                <If when={error()}>
                  <Label size={12} ink="notice" lines={4}>
                    {error()}
                  </Label>
                </If>
                <If when={workers.loading()}>
                  <Label size={12} ink="muted-foreground">
                    {tr('Loading result…')}
                  </Label>
                </If>
                <Each of={feed.entries()} key={(entry) => entry.id}>
                  {(entry) => (
                    <If
                      when={entry().row}
                      else={
                        <Action
                          label={
                            feed.loading() === entry().id
                              ? tr('Loading…')
                              : tr('Load worker details')
                          }
                          disabled={!!feed.loading() || !feed.ready()}
                          onPress={() => app.run(feed.load(entry().id))}
                        />
                      }
                    >
                      {(worker) => (
                        <WorkerRow
                          row={worker()}
                          now={app.clock()}
                          question={questions().get(worker().dispatchId)}
                          disabled={
                            !feed.ready() ||
                            !workers.available() ||
                            workers.busy(worker()) ||
                            workers.loading()
                          }
                          open={(row) => app.run(workers.details(row))}
                          stop={stop}
                          clear={(row) => app.run(workers.acknowledge(row))}
                        />
                      )}
                    </If>
                  )}
                </Each>
                <Each of={tasks.rows()} key={(row) => row.id}>
                  {(task) => (
                    <TaskRow
                      kind={task().kind}
                      title={task().name}
                      summary={task().progress || taskLabel(task().state)}
                      attention={task().state === 'blocked'}
                      time={task().startedAt}
                      now={app.clock()}
                      disabled={!!tasks.stopping() || !chat.ready()}
                      open={() => app.run(tasks.show(task()))}
                      stop={
                        task().stoppable
                          ? () => {
                              const pressed = task()
                              workers.close()
                              tasks.stop(pressed)
                            }
                          : undefined
                      }
                    />
                  )}
                </Each>
                <If
                  when={
                    tasks.view().incomplete || (tasks.view().isMonitoring && !tasks.rows().length)
                  }
                >
                  <Label lines={2} size={12} ink="muted-foreground">
                    {tr('Some background tasks have no details.')}
                  </Label>
                </If>
                <If when={tasks.view().offersStopAll}>
                  <Row
                    icon="Square"
                    label={tr('Stop all background tasks')}
                    disabled={!!tasks.stopping() || !chat.ready()}
                    onPress={() => {
                      workers.close()
                      tasks.stop()
                    }}
                  />
                </If>
                <Each of={others()} key={(row) => row.sessionId}>
                  {(row) => (
                    <Row
                      icon="ArrowUpRight"
                      label={tr('{{title}} · {{count}} running', {
                        title: row().title || tr('Other chat'),
                        count: row().running
                      })}
                      disabled={!feed.ready() || !isOrcaSessionId(row().sessionId)}
                      onPress={() => openSession(row().sessionId)}
                    />
                  )}
                </Each>
                <If when={feed.receipts().length}>
                  <Row
                    icon="ShieldCheck"
                    label={
                      feed.history()
                        ? tr('Hide decisions')
                        : tr('{{count}} recent decisions', { count: feed.receipts().length })
                    }
                    onPress={() => {
                      workers.close()
                      feed.history.set(!feed.history())
                    }}
                  />
                </If>
              </View>
            </If>
            <Result chat={chat} />
            <BackgroundDetails chat={chat} tasks={tasks} />
          </Scroll>
        </WorkerChip>
      </View>
    </If>
  )
}
