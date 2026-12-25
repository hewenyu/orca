/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { effect, List, untracked, View } from 'nsh'
import { tr } from '../../desktop/i18n/language'
import { Empty, Label, Row, Tool, Warning } from '../ui/controls'
import { resource, type Context } from './resource'
import { queue } from '../../desktop/git/file-review'
import { OrphanNotes } from './RecoverNote'

export function Changes(props: { ctx: Context }) {
  const ctx = props.ctx
  const { session, place, phone } = ctx
  const data = resource((cancel) => queue(ctx, cancel))
  let previous = false
  effect(() => {
    const top = phone.stack.routes().at(-1)?.name === 'changes'
    if (!previous && top) {
      untracked(() => {
        if (data.result()) {
          void data.refresh()
        }
      })
    }
    previous = top
  })
  return (
    <View style={{ flex: 1, gap: 12, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Label grow size={14} ink="sub" lines={1}>
          {data.result()?.branch ?? place.title}
        </Label>
        <Tool
          id="refresh-changes"
          glyph="RefreshCw"
          label="Refresh"
          disabled={data.pending()}
          onPress={() => void data.refresh()}
        />
      </View>
      <Warning message={data.error()} />
      <If when={data.result()}>{(result) => <OrphanNotes ctx={ctx} items={result().items} />}</If>
      <If
        when={data.result()?.items.length}
        else={
          <Empty glyph="GitBranch" title={data.pending() ? 'Loading…' : 'No changes'} message="" />
        }
      >
        <List
          each={data.result()?.items ?? []}
          style={{ flex: 1 }}
          estimatedItemSize={66}
          keyExtractor={(item) => item.key}
        >
          {(item) => (
            <Row
              id={`change-${item().filePath}`}
              title={item().filePath}
              glyph={item().isReviewed ? 'CircleCheck' : 'FileDiff'}
              detail={
                item().added !== undefined
                  ? `+${item().added} −${item().removed ?? 0}`
                  : tr(item().status)
              }
              subtitle={[
                tr(
                  item().scope === 'staged'
                    ? 'Staged'
                    : item().area === 'untracked'
                      ? 'Untracked'
                      : 'Unstaged'
                ),
                item().noteCount ? `${tr('Comments')} ${item().noteCount}` : ''
              ]
                .filter(Boolean)
                .join(' · ')}
              onPress={() =>
                phone.push({
                  name: 'diff',
                  session,
                  place,
                  path: item().filePath,
                  staged: item().scope === 'staged'
                })
              }
            />
          )}
        </List>
      </If>
    </View>
  )
}
