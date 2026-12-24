/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { cleanup, mount, signal, View } from 'nsh'
import { currentWindow } from 'nsh/desktop'
import { maintainRuntime } from './connection'
import type { RuntimeRpcClient } from './runtime'
import { Action, Label } from './ui/controls'
import { createDocuments, type Documents } from './editor/buffers'
import { reviews } from './git/review'
import { draftStore } from './chat/open'
import { Quit } from './editor/Quit'
import { createDesktop } from './shell/desktop'
import { Workbench } from './shell/Workbench'

type Session = { client: RuntimeRpcClient; pid: number }
function Connected(props: {
  session: Session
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
    props.notes
  )
  return (
    <View class="flex-1 bg-chrome" testID={`runtime-${app.pid}`}>
      <If
        when={app.available()}
        else={
          <View class="flex-1 justify-center items-center gap-3">
            <Label size={20} weight={600}>
              Sunshine
            </Label>
            <Label ink="muted-foreground">
              {app.notices().at(-1)?.message || 'Opening workspace…'}
            </Label>
            <If when={app.notices().length > 0}>
              <Action label="Retry" onPress={props.retry} />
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
  currentWindow().set({ title: 'Sunshine', minSize: { width: 820, height: 540 } })
  const notes = reviews()
  const drafts = draftStore()
  const documents = createDocuments(() => [...notes.pending(), ...drafts.unsaved()], drafts.writing)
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
              Sunshine
            </Label>
            <Label size={15} ink="muted-foreground">
              {status()}
            </Label>
            <If when={failure()}>
              <Label lines={3} ink="muted-foreground">
                {failure()}
              </Label>
              <Action primary label="Retry" onPress={connection.retry} />
            </If>
          </View>
        }
      >
        {(value) => (
          <Connected
            drafts={drafts}
            notes={notes}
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
