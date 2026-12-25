/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Clipboard, computed, Scroll, signal, View } from 'nsh'
import { tr } from '../../desktop/i18n/language'
import { workspaceKey } from '../buffers'
import { colors, Label, Tool, Warning } from '../ui/controls'
import type { Context } from './resource'
import type { Review } from '../../desktop/git/file-review'

export function OrphanNotes(p: { ctx: Context; items: Review['item'][] }) {
  const { place, session } = p.ctx
  const workspace = workspaceKey(place)
  const missing = computed(() =>
    Array.from(session.saved.notes())
      .filter(
        ([, draft]) =>
          draft.workspace === workspace &&
          draft.text &&
          !p.items.some(
            (row) => row.filePath === draft.path && (row.scope === 'staged') === draft.staged
          )
      )
      .map(([key]) => key)
  )
  return (
    <If when={missing().length}>
      <Scroll style={{ maxHeight: 138, flexShrink: 1 }}>
        <Each of={missing()} key={(key) => key}>
          {(key) => <RecoverNote ctx={p.ctx} draftKey={key()} />}
        </Each>
      </Scroll>
    </If>
  )
}

export function RecoverNote(p: { ctx: Context; draftKey: string; reselect?: boolean }) {
  const { saved } = p.ctx.session
  const draft = () => saved.notes().get(p.draftKey)
  const confirm = signal(false)
  const copied = signal(false)
  const error = signal('')
  async function copy() {
    try {
      await Clipboard.writeText(draft()?.text ?? '')
      copied.set(true)
      error.set('')
    } catch {
      error.set('Could not copy the comment.')
    }
  }
  return (
    <If when={draft()}>
      {(item) => (
        <View
          testID="recovered-note"
          style={{ backgroundColor: colors().panel, padding: 12, gap: 6 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Label weight={600} size={14}>
                {tr('Comment draft')}
              </Label>
              <Label size={13} ink="sub" lines={2}>
                {p.reselect ? tr('Select a line in the updated file.') : item().path}
              </Label>
            </View>
            <If when={item().text}>
              <Tool
                id="copy-draft"
                glyph={copied() ? 'Check' : 'Copy'}
                label="Copy"
                onPress={() => void copy()}
              />
            </If>
            <Tool
              id="discard-draft"
              glyph={confirm() ? 'Check' : 'Trash2'}
              label={confirm() ? 'Confirm' : 'Discard'}
              ink="danger"
              onPress={() => {
                if (confirm()) {
                  saved.note(p.draftKey)
                } else {
                  confirm.set(true)
                }
              }}
            />
          </View>
          <If when={item().text}>
            <Label lines={3}>{item().text}</Label>
          </If>
          <Warning message={error()} />
        </View>
      )}
    </If>
  )
}
