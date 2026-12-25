/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { recordShortcut } from './record'
import { signal, View, token, cleanup, effect, type KeyEvent } from 'nsh'
import { Input, Button } from 'nsh/base'
import { formatKeybinding } from '../../../src/shared/keybindings/formatting'
import { keybindingFromInputForAction } from '../../../src/shared/keybindings/input'
import type { KeybindingDefinition } from '../../../src/shared/keybindings/types'
import { isKeybindingPotentialTerminalConflict } from '../../../src/shared/keybindings/effective'
import { tr } from '../i18n/language'
import { errorText } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { Action, Icon, Tool, Geist, Label } from '../ui/controls'
import { title } from './titles'

export const inputStyle = () => ({
  paddingHorizontal: 9,
  minWidth: 0,
  height: 32,
  flex: 1,
  borderRadius: 8,
  fontFamily: Geist,
  fontSize: 13,
  color: token('foreground'),
  placeholderColor: token('muted-foreground'),
  borderColor: token('border'),
  backgroundColor: token('background'),
  borderWidth: 1
})
type Props = ShellProps & { item: KeybindingDefinition; first: boolean }
function Edit(props: Props & { close: () => void }) {
  const { app, item } = props
  const keys = app.shortcuts
  const initial = keys.bindings(item.id).join(', ')
  const text = signal(initial)
  const error = signal('')
  const listening = () => keys.recording() === item.id
  function listen(on: boolean) {
    if (on || listening()) {
      keys.recording.set(on ? item.id : undefined)
    }
  }
  cleanup(() => listen(false))
  effect(() => {
    if (listening()) {
      return recordShortcut(
        (binding) => {
          text.set(binding)
          error.set('')
          listen(false)
        },
        () => listen(false)
      )
    }
  })
  async function save(value: string | null) {
    error.set('')
    listen(false)
    try {
      if (initial !== keys.bindings(item.id).join(', ')) {
        throw new Error(tr('The shortcut changed. Close and reopen the editor.'))
      }
      await keys.change(item.id, value)
      props.close()
    } catch (reason) {
      error.set(errorText(reason))
    }
  }
  function record(e: KeyEvent) {
    if (!listening() || e.repeat) {
      return
    }
    if (e.key === 'Escape') {
      listen(false)
      return
    }
    const { control, shift, alt, platform: meta } = e.modifiers
    const next = keybindingFromInputForAction(
      item.id,
      { control, shift, alt, meta, key: e.key, code: e.code },
      keys.os()
    )
    if (!next.ok) {
      if (next.errorCode !== 'modifierOnly') {
        error.set(next.error)
      }
      return
    }
    text.set(next.value)
    error.set('')
    listen(false)
  }
  return (
    <View style={{ gap: 10 }}>
      <Label lines={3} ink="muted-foreground" size={12}>
        {tr('Enter shortcuts separated by commas, or record a key combination.')}
      </Label>
      <View class="flex-row items-center gap-2">
        <If
          when={listening()}
          else={
            <Input
              testID={`binding-input-${item.id}`}
              value={text()}
              onChange={(e) => text.set(e.value)}
              autoFocus
              onSubmit={() => void save(text())}
              style={inputStyle()}
            />
          }
        >
          <View class="flex-1" captureKeys="all" onKeyDown={record}>
            <Input
              testID="binding-recorder"
              autoFocus
              value=""
              placeholder={tr('Press a shortcut')}
              style={inputStyle()}
            />
          </View>
        </If>
        <Tool
          testID="binding-listen"
          name={listening() ? 'Square' : 'Keyboard'}
          label={listening() ? tr('Stop recording') : tr('Record shortcut')}
          onPress={() => listen(!listening())}
        />
        <Tool
          testID="binding-clear"
          name="Trash2"
          label={tr('Unassign shortcut')}
          onPress={() => text.set('')}
        />
      </View>
      <If when={!!error()}>
        <Label size={12} lines={6} ink="destructive">
          {error()}
        </Label>
      </If>
      <View class="flex-row items-center gap-2">
        <Tool
          testID="binding-reset"
          name="RotateCcw"
          label={tr('Reset to default')}
          disabled={!!keys.saving()}
          onPress={() => void save(null)}
        />
        <View class="flex-1" />
        <Action testID="binding-cancel" label={tr('Cancel')} onPress={props.close} />
        <Action
          testID="binding-save"
          label={tr('Save')}
          primary
          disabled={!!keys.saving() || listening()}
          onPress={() => void save(text())}
        />
      </View>
    </View>
  )
}
export function Binding(props: Props) {
  const { app, item } = props
  const keys = app.shortcuts
  const chords = () => keys.bindings(item.id)
  const editing = signal(false)
  const conflict = () => keys.conflicts().some((c) => c.actionIds.includes(item.id))
  return (
    <View
      style={{
        borderTopWidth: props.first ? 0 : 1,
        borderColor: token('border'),
        gap: 8,
        paddingVertical: 14
      }}
    >
      <View class="flex-row items-center gap-2">
        <Label grow weight={500} lines={2}>
          {title(item)}
        </Label>
        <If when={keys.modified(item.id)}>
          <Icon name="Circle" ink="notice" size={8} />
        </If>
        <Tool
          name="Pencil"
          testID={`binding-edit-${item.id}`}
          label={tr('Edit shortcut')}
          onPress={() => editing.update((v) => !v)}
          size={13}
          side={22}
        />
      </View>
      <If when={conflict()}>
        <Label size={12} ink="destructive">
          {tr('Shortcut conflict')}
        </Label>
      </If>
      <If
        when={editing()}
        else={
          <View style={{ gap: 7 }}>
            <If
              when={
                chords().length > 0 &&
                (item.scope === 'terminal' || isKeybindingPotentialTerminalConflict(item))
              }
            >
              <View
                class="self-start flex-row items-center gap-1"
                style={{
                  borderWidth: 1,
                  borderColor: token('border'),
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  height: 22
                }}
              >
                <Icon name="Terminal" size={12} />
                <Label ink="muted-foreground" size={11}>
                  {!isKeybindingPotentialTerminalConflict(item)
                    ? tr('Terminal')
                    : app.terminalShortcuts()
                      ? tr('Sunshine first')
                      : tr('Terminal first')}
                </Label>
              </View>
            </If>
            <Button
              testID={`binding-${item.id}`}
              onPress={() => editing.set(true)}
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
                gap: 8,
                padding: 5,
                borderRadius: 6,
                minHeight: 31
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
            >
              <If when={!chords().length}>
                <Icon name="Plus" size={14} />
              </If>
              <Each of={chords()} key={(value) => value}>
                {(chord) => (
                  <View class="flex-row items-center" style={{ gap: 5 }}>
                    <Each of={formatKeybinding(chord(), keys.os())}>
                      {(key, i) => (
                        <View class="flex-row items-center" style={{ gap: 5 }}>
                          <If when={i() > 0}>
                            <Label size={12} ink="muted-foreground">
                              +
                            </Label>
                          </If>
                          <View
                            class="items-center justify-center"
                            style={{
                              borderWidth: 1,
                              borderColor: token('border'),
                              borderRadius: 4,
                              paddingHorizontal: 6,
                              minWidth: 23,
                              height: 23,
                              backgroundColor: token('muted')
                            }}
                          >
                            <Label size={12} weight={500}>
                              {key()}
                            </Label>
                          </View>
                        </View>
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </Button>
          </View>
        }
      >
        <Edit app={app} item={item} first={props.first} close={() => editing.set(false)} />
      </If>
    </View>
  )
}
