/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { cleanup, effect, mount, signal, untracked, View } from 'nsh'
import { tr } from './i18n/language'
import { currentWindow } from 'nsh/desktop'
import { maintainRuntime } from './connection'
import type { RuntimeRpcClient } from './runtime'
import { Action, Label } from './ui/controls'
import { createDocuments, type Documents } from './editor/buffers'
import { reviews } from './git/review'
import { draftStore } from './chat/open'
import { reportUnsaved } from './settings/protect'
import { followAutoSave } from './editor/auto-save'
import { Quit } from './editor/Quit'
import { preferences } from './shell/preferences'
import { createDesktop } from './shell/desktop'
import { Workbench } from './shell/Workbench'

type Session = { client: RuntimeRpcClient; pid: number }
function Connected(props: {
  session: Session
  prefs: ReturnType<typeof preferences>
  documents: Documents
  drafts: ReturnType<typeof draftStore>
  notes: ReturnType<typeof reviews>
  retry: () => void
}) {
  const app = createDesktop(
    props.session.client,
    props.session.pid,
    props.documents,
    props.drafts,
    props.notes,
    props.prefs
  )
  effect(() => {
    const reason = props.prefs.error()
    if (reason) {
      untracked(() => {
        props.prefs.error.set(undefined)
        app.fail(reason)
      })
    }
  })
  followAutoSave(app)
  reportUnsaved(app)
  return (
    <View class="flex-1 bg-chrome" testID={`runtime-${app.pid}`}>
      <If
        when={app.available()}
        else={
          <View class="flex-1 justify-center items-center gap-3">
            <Label size={20} weight={600}>
              {tr('Sunshine')}
            </Label>
            <Label ink="muted-foreground">
              {app.notices().at(-1)?.message || tr('Opening workspace…')}
            </Label>
            <If when={app.notices().length > 0}>
              <Action label={tr('Retry')} onPress={props.retry} />
            </If>
          </View>
        }
      >
        <Workbench app={app} />
      </If>
    </View>
  )
}
function App() {
  currentWindow().set({ title: tr('Sunshine'), minSize: { width: 820, height: 540 } })
  const prefs = preferences()
  const notes = reviews()
  const drafts = draftStore()
  const documents = createDocuments(
    () => [...notes.pending(), ...drafts.unsaved()],
    () => drafts.writing() || notes.applying().size > 0
  )
  const session = signal<Session | null>(null)
  const status = signal('Connecting…')
  const failure = signal('')
  const connection = maintainRuntime({
    connecting: (reconnect) => {
      session.set(null)
      status.set(reconnect ? 'Reconnecting…' : 'Connecting…')
      failure.set('')
    },
    connected: (client, pid) => session.set({ client, pid }),
    failed: (message) => {
      session.set(null)
      status.set('Disconnected')
      failure.set(message)
    }
  })
  cleanup(connection.close)
  return (
    <View class="flex-1 bg-background">
      <If
        when={session()}
        else={
          <View class="flex-1 items-center justify-center gap-3">
            <Label size={26} weight={600}>
              {tr('Sunshine')}
            </Label>
            <Label size={15} ink="muted-foreground">
              {tr(status())}
            </Label>
            <If when={failure()}>
              <Label lines={3} ink="muted-foreground">
                {tr(failure())}
              </Label>
              <Action primary label={tr('Retry')} onPress={connection.retry} />
            </If>
          </View>
        }
      >
        {(value) => (
          <Connected
            drafts={drafts}
            notes={notes}
            prefs={prefs}
            session={value()}
            documents={documents}
            retry={connection.retry}
          />
        )}
      </If>
      <Quit documents={documents} />
    </View>
  )
}
mount(App)
