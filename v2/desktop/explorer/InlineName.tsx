/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, signal, token, effect, keymap, cleanup } from 'nsh'
import { Input } from 'nsh/base'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { Geist, Label, Tool, Icon } from '../ui/controls'
import { FileIcon } from '../ui/FileIcon'
import { tr } from '../i18n/language'
import type { EntryEdit } from './menu'

export function InlineName(props: ShellProps & { edit: EntryEdit; depth: number }) {
  return (
    <Each of={[props.edit]} key={(entry) => entry.key}>
      {(entry) => <NameField app={props.app} edit={entry()} depth={props.depth} />}
    </Each>
  )
}

function NameField(props: ShellProps & { edit: EntryEdit; depth: number }) {
  const edit = props.edit
  const name = signal(edit.initial)
  const busy = signal(false)
  const error = signal('')
  const close = () =>
    props.app.entryEdit.update((current) => (current === edit ? undefined : current))
  function cancel() {
    if (!busy()) {
      close()
    }
  }
  function blur() {
    props.app.entryFocus.update((current) => (current === edit.key ? undefined : current))
  }
  cleanup(blur)
  effect(() => {
    if (props.app.naming() && !props.app.surface()) {
      return keymap.bind('escape', cancel, { when: 'always' })
    }
  })
  async function submit() {
    if (busy() || !name().trim() || props.app.entryEdit() !== edit) {
      return
    }
    busy.set(true)
    error.set('')
    try {
      await edit.save(name())
      close()
    } catch (reason) {
      error.set(errorText(reason))
      busy.set(false)
    }
  }
  return (
    <View style={{ paddingLeft: props.depth * 14 + 4, gap: 4, paddingVertical: 2 }}>
      <View class="flex-row items-center" style={{ gap: 3 }}>
        <If when={edit.folder} else={<FileIcon path={name()} />}>
          <Icon name="Folder" />
        </If>
        <Input
          class="flex-1 min-w-0"
          testID="name"
          autoFocus
          value={name()}
          readonly={busy()}
          onFocus={() => props.app.entryFocus.set(edit.key)}
          onBlur={blur}
          accessibilityLabel={
            edit.initial ? tr('Rename') : edit.folder ? tr('New folder') : tr('New file')
          }
          ref={(ref) => {
            ref.reveal({ vertical: 'nearest', animated: false })
            const dot = edit.initial.lastIndexOf('.')
            ref.setSelection(0, !edit.folder && dot > 0 ? dot : edit.initial.length)
          }}
          style={{
            height: 26,
            fontFamily: Geist,
            fontSize: 12,
            borderWidth: 1,
            borderRadius: 5,
            paddingHorizontal: 6,
            borderColor: token(error() ? 'destructive' : 'ring'),
            color: token('foreground'),
            backgroundColor: token('background')
          }}
          onChange={(e) => name.set(e.value)}
          onSubmit={() => void submit()}
        />
        <Tool
          name="Check"
          testID="confirm"
          side={22}
          size={14}
          label={tr('Confirm')}
          disabled={busy() || !name().trim()}
          onPress={() => void submit()}
        />
        <Tool
          name="X"
          side={22}
          size={14}
          label={tr('Cancel')}
          disabled={busy()}
          onPress={cancel}
        />
      </View>
      <If when={error()}>
        <Label ink="destructive" lines={0} size={11}>
          {error()}
        </Label>
      </If>
    </View>
  )
}
