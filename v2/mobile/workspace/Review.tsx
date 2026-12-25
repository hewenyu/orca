/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, Keyboard, signal, View } from 'nsh'
import { DiffView, type DiffLineRange } from 'nsh/base'
import { tr } from '../../desktop/i18n/language'
import { language } from '../../desktop/panes/file-metadata'
import { Body, colors, Empty, Field, Label, Tool, Warning, notice } from '../ui/controls'
import { resource, type Context } from './resource'
import type { DiffComment } from '../../../src/shared/file-review/diff-comment-types'
import { loadDiff, markViewed, notes, remove, type Review } from '../../desktop/git/file-review'
import { draftNote } from './note-draft'
import { RecoverNote } from './RecoverNote'

export function Diff(props: { ctx: Context; path: string; staged: boolean }) {
  const { ctx, path, staged } = props
  const review = resource((cancel) => loadDiff(ctx, path, staged, cancel))
  const error = signal('')
  const busy = signal(false)
  const draft = draftNote(ctx, path, staged, review.result)
  const { target, text, customLine } = draft
  const selected = signal<DiffLineRange | null>(null)
  const showNotes = signal(false)
  const removing = signal<DiffComment>()
  const comments = computed(() => {
    const value = review.result()
    return value ? notes(value) : []
  })
  const rows = computed(() => review.result()?.data.modified.split(/\r?\n/) ?? [])
  function select(range: DiffLineRange | null) {
    if (busy() || target()) {
      return
    }
    error.set('')
    if (range?.side === 'old') {
      error.set('Select a line on the modified side.')
      return
    }
    const line = range ? range.end + 1 : 0
    if (line > rows().length) {
      return
    }
    showNotes.set(false)
    draft.select({ line, start: range ? range.start + 1 : 0 })
  }
  async function change(write: (base: Review) => Promise<Review>) {
    const value = review.result()
    if (!value || busy()) {
      return
    }
    busy.set(true)
    removing.set(undefined)
    error.set('')
    try {
      const fresh = await loadDiff(ctx, path, staged, new AbortController().signal)
      if (fresh.identity !== value.identity) {
        Keyboard.dismiss()
        review.result.set(fresh)
        selected.set(null)
        throw new Error('The file changed. Review it again.')
      }
      const editing = !!target()
      const next = await write(fresh)
      if (editing) {
        Keyboard.dismiss()
      }
      review.result.set(next)
    } catch (problem) {
      error.set(notice(problem))
    } finally {
      busy.set(false)
    }
  }
  function confirmDelete() {
    const expected = removing()
    if (!expected) {
      return
    }
    void change(async (fresh) => {
      const next = await remove(ctx, fresh, expected)
      if (next.comments.some((note) => note.id === expected.id)) {
        error.set('This comment has changed. Review it before deleting.')
      }
      return next
    })
  }
  function save() {
    let line = target()
    if (!line || !text().trim()) {
      return
    }
    if (!line.line && customLine()) {
      const n = Number(customLine())
      if (!Number.isInteger(n) || n < 1 || n > rows().length || !review.result()?.data.modified) {
        error.set('Choose a line in the modified file.')
        return
      }
      line = { line: n, start: n }
    }
    const selection = line
    void change((value) => draft.submit(value, selection))
  }
  function toggle() {
    const viewed = !review.result()?.item.isReviewed
    void change((value) => markViewed(ctx, value, viewed))
  }
  return (
    <If
      when={review.result()}
      else={
        <Body>
          <Warning message={review.error()} />
          <If when={!review.pending()}>
            <RecoverNote ctx={ctx} draftKey={draft.key} />
          </If>
          <If
            when={review.pending()}
            else={
              <Tool
                id="retry"
                label="Retry"
                glyph="RefreshCw"
                onPress={() => void review.refresh()}
              />
            }
          >
            <Label ink="sub">{tr('Loading…')}</Label>
          </If>
        </Body>
      }
    >
      {(value) => (
        <>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 12,
              borderBottomWidth: 1,
              borderColor: colors().divider,
              gap: 4
            }}
          >
            <Label size={13} lines={1} grow>
              {tr(staged ? 'Staged' : 'Unstaged')}
            </Label>
            <Tool
              id="mark-reviewed"
              glyph={value().item.isReviewed ? 'CircleCheck' : 'Circle'}
              ink={value().item.isReviewed ? 'good' : 'sub'}
              label={value().item.isReviewed ? 'Mark as unviewed' : 'Mark as viewed'}
              disabled={busy() || !!target()}
              onPress={toggle}
            />
            <Tool
              id="new-note"
              glyph="Plus"
              label="Add comment"
              onPress={() => select(selected())}
              disabled={busy() || !!target()}
            />
            <Tool
              id="notes"
              glyph={showNotes() ? 'FileDiff' : 'MessageSquare'}
              label={showNotes() ? 'Show diff' : 'Comments'}
              onPress={() => {
                removing.set(undefined)
                showNotes.set(!showNotes())
              }}
              disabled={busy() || !!target()}
            />
            <Label id="note-count" ink="sub" size={14}>
              {comments().length}
            </Label>
          </View>
          <Warning message={error()} />
          <If
            when={showNotes()}
            else={
              <If
                when={!value().data.binary}
                else={<Empty glyph="File" title="Binary file changed" message="" />}
              >
                <DiffView
                  testID="diff"
                  style={{ flex: 1 }}
                  oldValue={value().data.original}
                  newValue={value().data.modified}
                  language={language(path)}
                  layout="unified"
                  softWrap
                  lineNumbers
                  fontSize={13}
                  lineHeight={21}
                  annotations={comments()
                    .filter(
                      ({ note, stale }) =>
                        !stale && note.lineNumber > 0 && note.lineNumber <= rows().length
                    )
                    .map(({ note }) => ({ line: note.lineNumber - 1, id: note.id, side: 'new' }))}
                  renderAnnotation={(a) => (
                    <View style={{ padding: 10, backgroundColor: colors().panel }}>
                      <Label size={14}>
                        {comments().find((row) => row.note.id === a.id)?.note.body ?? ''}
                      </Label>
                    </View>
                  )}
                  onLineNumberPress={({ line }) =>
                    select({ start: line.line, end: line.line, side: line.side })
                  }
                  onLineSelectionChange={(e) => selected.set(e.range)}
                />
              </If>
            }
          >
            <Body>
              <If when={!comments().length}>
                <Empty
                  title="No comments"
                  message="Select a line number in the diff to add a comment."
                  glyph="MessageSquare"
                />
              </If>
              <Each of={comments()} key={(row) => row.note.id}>
                {(row) => (
                  <View
                    style={{
                      gap: 6,
                      backgroundColor: colors().panel,
                      borderRadius: 12,
                      padding: 12
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Label ink="sub" size={13} grow>
                        {row().note.lineNumber
                          ? `${tr('Line')} ${row().note.lineNumber}`
                          : tr('File note')}
                        {row().stale ? ` · ${tr('Outdated')}` : ''}
                      </Label>
                      <If
                        when={removing()?.id === row().note.id}
                        else={
                          <Tool
                            id="remove-note"
                            label="Delete comment"
                            glyph="Trash2"
                            disabled={busy()}
                            onPress={() => removing.set(row().note)}
                          />
                        }
                      >
                        <Tool
                          id="keep"
                          glyph="X"
                          label="Cancel"
                          onPress={() => removing.set(undefined)}
                        />
                        <Tool
                          id="confirm-delete"
                          glyph="Check"
                          ink="danger"
                          label="Delete comment"
                          disabled={busy()}
                          onPress={confirmDelete}
                        />
                      </If>
                    </View>
                    <Label id="note-body">{row().note.body}</Label>
                  </View>
                )}
              </Each>
            </Body>
          </If>
          <If when={draft.changed()}>
            <RecoverNote ctx={ctx} draftKey={draft.key} reselect />
          </If>
          <If
            when={target()}
            else={
              <If when={!showNotes()}>
                <Label size={12} center ink="sub">
                  {tr('Select a line number to comment.')}
                </Label>
              </If>
            }
          >
            {(line) => (
              <View
                style={{ borderTopWidth: 1, borderColor: colors().divider, padding: 12, gap: 6 }}
              >
                <Label ink="sub" size={13} lines={1}>
                  {line().line
                    ? `${tr('Line')} ${line().line} · ${rows()[line().line - 1]}`
                    : tr('File note')}
                </Label>
                <If when={!line().line && !value().data.binary && value().data.modified}>
                  <Field
                    id="note-line"
                    disabled={busy()}
                    value={customLine()}
                    placeholder="Line number (optional)"
                    onChange={(value) => draft.update({ customLine: value })}
                  />
                </If>
                <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                  <Tool
                    id="cancel-note"
                    glyph="X"
                    label="Cancel"
                    disabled={busy()}
                    onPress={() => {
                      Keyboard.dismiss()
                      draft.cancel()
                    }}
                  />
                  <View style={{ flex: 1 }}>
                    <Field
                      id="comment"
                      disabled={busy()}
                      value={text()}
                      placeholder="Add comment"
                      onChange={(value) => draft.update({ text: value })}
                      onSubmit={save}
                    />
                  </View>
                  <Tool
                    id="save-note"
                    label="Save"
                    glyph="Check"
                    disabled={busy() || !text().trim()}
                    primary
                    onPress={save}
                  />
                </View>
              </View>
            )}
          </If>
        </>
      )}
    </If>
  )
}
