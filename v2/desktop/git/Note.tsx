/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { View, token, signal, computed } from 'nsh'
import { Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import type { ShellProps } from '../shell/desktop'
import { Geist, Tool, Label, Action } from '../ui/controls'
import { elevation } from '../ui/surfaces'
import { draftMenu } from '../chat/open'
import { notePrompt } from './review'
import type { WorkspaceNotes } from './workspace-notes'
export function Note(props: ShellProps & { tab: string; id: string; workspace?: WorkspaceNotes }) {
  const { app, tab, id } = props
  const note = computed(() => app.reviews.list(tab).find((value) => value.id === id))
  const height = signal(54)
  const editing = signal(!note()?.text)
  const saving = signal(false)
  const edit = () => editing.set(true)
  function save() {
    const item = note()
    if (item && props.workspace && !saving()) {
      saving.set(true)
      app.run(props.workspace.save(item).finally(() => saving.set(false)))
    }
  }
  const remove = () => app.reviews.edit(tab, id)
  function send() {
    const item = note()
    if (item?.text.trim()) {
      app.run(Menu.popup(draftMenu(app, notePrompt([item]))))
    }
  }
  return (
    <View
      class="bg-panel"
      style={{
        padding: 9,
        gap: 5,
        borderWidth: 1,
        borderColor: token('border'),
        borderRadius: 8,
        boxShadow: elevation.embedded,
        margin: 6
      }}
    >
      <View class="flex-row items-center">
        <Label
          size={11}
          ink="muted-foreground"
          grow
        >{`${note()?.path} · ${(note()?.line ?? 0) + 1}`}</Label>
        <Tool
          name="Pencil"
          size={12}
          side={20}
          label={tr('Edit comment')}
          disabled={saving()}
          onPress={edit}
        />
        <Tool
          name="Trash2"
          size={12}
          side={20}
          label={tr('Remove comment')}
          disabled={saving()}
          onPress={remove}
        />
      </View>
      <If
        when={editing()}
        else={
          <Label size={13} lines={12}>
            {note()?.text}
          </Label>
        }
      >
        <Input
          multiline
          autoFocus
          testID="comment"
          value={note()?.text ?? ''}
          placeholder={tr('Add a comment…')}
          style={{
            fontFamily: Geist,
            fontSize: 13,
            height: height(),
            lineHeight: 19,
            padding: 6,
            color: token('foreground'),
            backgroundColor: token('background'),
            borderColor: token('border'),
            borderWidth: 1,
            borderRadius: 5
          }}
          onContentSizeChange={(e) =>
            height.set(Math.min(224, Math.max(54, Math.ceil(e.size.height) + 12)))
          }
          onChange={(e) => app.reviews.edit(tab, id, e.value)}
        />
      </If>
      <View class="flex-row items-center justify-end gap-2" style={{ flexWrap: 'wrap' }}>
        <If when={editing()}>
          <Action
            label={tr('Keep in this tab')}
            testID="done-comment"
            disabled={!note()?.text.trim()}
            onPress={() => editing.set(false)}
          />
        </If>
        <If when={!editing() && props.workspace?.available() && note()?.side === 'new'}>
          <Action
            label={tr('Save to workspace')}
            testID="save-shared-comment"
            disabled={saving()}
            onPress={save}
          />
        </If>
        <Action
          primary
          icon="MessageSquare"
          label={tr('Send to Agent')}
          testID="send-comment"
          disabled={!note()?.text.trim()}
          onPress={send}
        />
      </View>
    </View>
  )
}
