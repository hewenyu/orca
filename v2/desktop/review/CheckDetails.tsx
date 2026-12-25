/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Text, Scroll, token, signal, cleanup } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import type { OpenCheckRunDetailsState } from '../../../src/shared/editor/views/editor-tab-view-types'
import type { PRCheckRunDetails, PRCheckJob } from '../../../src/shared/github/checks/check-types'
import { openFile } from '../panes/files'
import { actionMenu, enabled } from '../settings/source/control'
import { Label, Icon, Tool, Divider } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import { record, errorText } from '../shell/catalog'
import { webAddress, openPage } from '../inspector/external'
import { resultMark } from './Runs'

function valid(value: unknown): value is PRCheckRunDetails {
  return (
    record(value) &&
    typeof value.name === 'string' &&
    Array.isArray(value.annotations) &&
    value.annotations.every((a) => record(a) && typeof a.message === 'string') &&
    Array.isArray(value.jobs) &&
    value.jobs.every(
      (job) =>
        record(job) &&
        typeof job.name === 'string' &&
        Array.isArray(job.steps) &&
        job.steps.every((s) => record(s) && typeof s.name === 'string')
    )
  )
}
function relative(file: string | null): file is string {
  return (
    !!file &&
    file.split('/').every((s) => !!s && s !== '.' && s !== '..' && !/[\\:\p{Cc}]/u.test(s))
  )
}

function Job(props: ShellProps & { job: PRCheckJob; index: number }) {
  const { app, job } = props
  const expanded = signal(job.conclusion === 'failure' || props.index === 0)
  const log = signal(false)
  const mark = resultMark(job.conclusion || job.status)
  return (
    <View style={{ gap: 5, paddingHorizontal: 18, paddingVertical: 9 }}>
      <View class="flex-row items-center" style={{ gap: 6 }}>
        <Button
          class="flex-row items-center flex-1"
          style={{ gap: 6 }}
          onPress={() => expanded.update((v) => !v)}
          testID={`job-${props.index}`}
        >
          <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={13} />
          <Icon name={mark.name} ink={mark.ink} size={14} />
          <Label weight={600} grow lines={2}>
            {job.name}
          </Label>
        </Button>
        <If when={job.url}>
          {(url) => (
            <Tool
              name="Globe"
              label={tr('Open job')}
              size={14}
              onPress={() => app.run(openPage(url()))}
            />
          )}
        </If>
      </View>
      <If when={expanded()}>
        <View style={{ paddingLeft: 19, gap: 4 }}>
          <Each of={job.steps}>
            {(step) => (
              <View class="flex-row items-center" style={{ gap: 6 }}>
                <Icon
                  name={resultMark(step().conclusion || step().status).name}
                  ink={resultMark(step().conclusion || step().status).ink}
                  size={12}
                />
                <Label lines={3} size={12} grow>
                  {step().name}
                </Label>
                <Label size={11} ink="muted-foreground">
                  {step().conclusion || step().status}
                </Label>
              </View>
            )}
          </Each>
          <If
            when={job.logTail}
            else={
              <If when={job.logState === 'error'}>
                <Label ink="destructive" size={12}>
                  {tr('Could not load the job log.')}
                </Label>
              </If>
            }
          >
            {(tail) => (
              <View style={{ gap: 5 }}>
                <Button
                  onPress={() => log.update((v) => !v)}
                  class="flex-row items-center"
                  style={{ height: 28, gap: 5 }}
                >
                  <Icon name={log() ? 'ChevronDown' : 'ChevronRight'} size={12} />
                  <Label size={12}>{tr('Log tail')}</Label>
                </Button>
                <If when={log()}>
                  <View class="bg-muted" style={{ padding: 10, borderRadius: 7 }}>
                    <Text
                      style={{
                        fontFamily: 'monospace',
                        fontSize: 12,
                        lineHeight: 17,
                        color: token('foreground')
                      }}
                    >
                      {tail()}
                    </Text>
                  </View>
                </If>
              </View>
            )}
          </If>
        </View>
      </If>
    </View>
  )
}

export function CheckDetails(props: ShellProps & { state: OpenCheckRunDetailsState }) {
  const { app, state } = props
  const tree = app.catalog.active()
  const { check } = state
  const error = signal('')
  const loading = signal(false)
  const info = signal<PRCheckRunDetails>()
  const mark = () =>
    resultMark(info()?.conclusion || info()?.status || check.conclusion || check.status)
  const url = () => info()?.detailsUrl || info()?.url || check.url
  const controller = new AbortController()
  cleanup(() => controller.abort())
  async function load() {
    if (!tree || loading()) {
      return
    }
    loading.set(true)
    error.set('')
    try {
      const reply = await app.client.call(
        'github.prCheckDetails',
        {
          repo: `id:${tree.repoId}`,
          checkRunId: check.checkRunId,
          workflowRunId: check.workflowRunId,
          checkName: check.name,
          url: check.url,
          prRepo: state.githubRepository
        },
        60000,
        controller.signal
      )
      if (!valid(reply)) {
        throw new Error(tr('Details are unavailable for this check.'))
      }
      if (!controller.signal.aborted) {
        info.set(reply)
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        error.set(errorText(reason))
        info.set(undefined)
      }
    } finally {
      if (!controller.signal.aborted) {
        loading.set(false)
      }
    }
  }
  if (
    state.gitlabProjectRef ||
    check.gitlabJobId ||
    (!check.checkRunId && !check.workflowRunId && !check.url)
  ) {
    error.set(tr('Open the check on its hosting service for more details.'))
  } else {
    void load()
  }
  function draft() {
    const data = info()
    const text = [
      `Please investigate this check: ${check.name}`,
      url(),
      data?.summary,
      ...(data?.annotations ?? []).map((a) => `${a.path || ''}:${a.startLine ?? ''} ${a.message}`)
    ]
      .filter(Boolean)
      .join('\n\n')
    app.run(Menu.popup(actionMenu(app, 'fixChecks', text)))
  }
  return (
    <View class="flex-1 min-h-0 bg-background" testID="check-details">
      <View class="flex-row items-center" style={{ padding: 14, gap: 8 }}>
        <Icon name={mark().name} ink={mark().ink} size={16} />
        <View class="flex-1 min-w-0">
          <Label weight={600} size={15} lines={3}>
            {check.name}
          </Label>
          <Label size={12} ink="muted-foreground">
            {[
              info()?.conclusion || info()?.status || check.conclusion || check.status,
              check.observedHeadSha?.slice(0, 8)
            ]
              .filter(Boolean)
              .join(' · ')}
          </Label>
        </View>
        <If when={enabled(app)}>
          <Tool name="MessageSquare" label={tr('Ask an agent…')} onPress={draft} />
        </If>
        <If when={url()}>
          {(link) => (
            <Tool
              name="Globe"
              label={tr('Open check in browser')}
              disabled={!webAddress(link())}
              onPress={() => app.run(openPage(link()))}
            />
          )}
        </If>
        <If when={!check.gitlabJobId && !state.gitlabProjectRef}>
          <Tool
            name="RefreshCw"
            label={tr('Refresh')}
            disabled={loading()}
            testID="reload-check"
            onPress={() => void load()}
          />
        </If>
      </View>
      <Divider />
      <Scroll class="flex-1">
        <If when={error() || loading()}>
          <View style={{ padding: 18 }}>
            <Label ink={error() ? 'destructive' : 'muted-foreground'} lines={8}>
              {error() || tr('Loading check details…')}
            </Label>
          </View>
        </If>
        <If when={info()}>
          {(data) => (
            <View testID="check-results">
              <If when={data().title || data().summary || data().text}>
                <View style={{ padding: 18, gap: 7 }}>
                  <If when={data().title}>
                    <Label weight={600} lines={6}>
                      {data().title}
                    </Label>
                  </If>
                  <Each of={[data().summary, data().text].filter(Boolean)}>
                    {(value) => (
                      <Text style={{ fontSize: 13, lineHeight: 19, color: token('foreground') }}>
                        {value()}
                      </Text>
                    )}
                  </Each>
                </View>
              </If>
              <Each of={data().jobs}>
                {(job, index) => <Job app={app} job={job()} index={index()} />}
              </Each>
              <If when={data().annotations.length}>
                <View style={{ padding: 18, gap: 9 }}>
                  <Label weight={600}>
                    {tr('Annotations ({{count}})', { count: data().annotations.length })}
                  </Label>
                  <Each of={data().annotations}>
                    {(note, i) => (
                      <View
                        class="bg-muted"
                        style={{ padding: 11, borderRadius: 8, gap: 5 }}
                        testID={`annotation-${i()}`}
                      >
                        <If when={note().path}>
                          {(path) => (
                            <Button
                              disabled={!relative(path())}
                              onPress={() => {
                                if (relative(path()) && tree?.id === app.catalog.activeId()) {
                                  app.run(openFile(app, path(), note().startLine || 1))
                                }
                              }}
                            >
                              <Label weight={500} size={12} ink="focus" lines={2}>
                                {[path(), note().startLine].filter(Boolean).join(':')}
                              </Label>
                            </Button>
                          )}
                        </If>
                        <If when={note().title}>
                          <Label size={12} weight={600} lines={5}>
                            {note().title}
                          </Label>
                        </If>
                        <Text style={{ fontSize: 12, lineHeight: 18, color: token('foreground') }}>
                          {note().message}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </View>
          )}
        </If>
      </Scroll>
    </View>
  )
}
