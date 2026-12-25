/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, Scroll, View } from 'nsh'
import { Menu } from 'nsh/desktop'
import type { ShellProps } from '../shell/desktop'
import type { WorkspaceNotes } from './workspace-notes'
import { tr } from '../i18n/language'
import { Action, Label, Tool } from '../ui/controls'
import { draftMenu } from '../chat/open'

type Props = ShellProps & { notes: WorkspaceNotes }
export function OtherNotes(p: Props) {
  return (
    <If when={p.notes.groups().other.length}>
      <Scroll style={{ maxHeight: 155 }}>
        <Each of={p.notes.groups().other} key={(row) => row.note.id}>
          {(row) => <SharedNote app={p.app} notes={p.notes} id={row().note.id} />}
        </Each>
      </Scroll>
    </If>
  )
}
export function SharedNote(p: Props & { id: string }) {
  const current = computed(() => p.notes.saved().find((row) => row.note.id === p.id))
  function send() {
    const row = current()
    if (!row || row.stale) {
      return
    }
    const { filePath, lineNumber, startLine, body } = row.note
    const line = lineNumber ? `:${startLine ? `${startLine}-` : ''}${lineNumber}` : ''
    p.app.run(Menu.popup(draftMenu(p.app, `${filePath}${line}\n${body}`)))
  }
  return (
    <If when={current()}>
      {(row) => (
        <View
          class="bg-panel"
          testID="saved-comment"
          style={{ padding: 10, margin: 6, gap: 5, borderRadius: 8 }}
        >
          <View class="flex-row items-center gap-2">
            <Label size={11} grow ink="muted-foreground">
              {row().note.lineNumber
                ? tr('{{path}} · line {{line}}', {
                    path: row().note.filePath,
                    line: row().note.lineNumber
                  })
                : row().note.filePath}
            </Label>
            <If
              when={row().stale}
              else={
                <Action label={tr('Send to Agent')} testID="send-saved-comment" onPress={send} />
              }
            >
              <Label size={11} ink="notice">
                {tr('Outdated')}
              </Label>
            </If>
            <Tool
              testID="remove-saved-comment"
              label={tr('Remove comment')}
              name="Trash2"
              size={12}
              side={22}
              onPress={() => p.notes.confirm(row().note)}
            />
          </View>
          <Label size={13} lines={0}>
            {row().note.body}
          </Label>
        </View>
      )}
    </If>
  )
}
