/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { computed, Image, List, signal, View } from 'nsh'
import { Editor } from 'nsh/base'
import { compareDirEntries } from '../../../src/shared/file-listing/file-name-sort'
import { tr } from '../../desktop/i18n/language'
import { entries, language } from '../../desktop/panes/file-metadata'
import { record } from '../../desktop/shell/records'
import { Action, Body, colors, Empty, Field, Label, Row, Tool, Warning } from '../ui/controls'
import { resource, type Context } from './resource'

type FileProps = { ctx: Context; path: string }

export function Directory(props: FileProps) {
  const {
    path,
    ctx: { client, session, place, phone, worktree }
  } = props
  const query = signal('')
  const hidden = signal(false)
  const files = resource(async (cancel) => {
    const contents = await client.call(
      'files.readDir',
      { worktree, relativePath: path },
      30000,
      cancel
    )
    return entries(contents)
      .filter(
        (item) =>
          item.name !== '.git' &&
          item.name !== '.' &&
          item.name !== '..' &&
          !item.name.includes('/')
      )
      .sort(compareDirEntries)
  })
  const filtered = computed(() =>
    (files.result() ?? []).filter(
      (item) =>
        (hidden() || !item.name.startsWith('.')) &&
        item.name.toLowerCase().includes(query().toLowerCase())
    )
  )
  return (
    <View style={{ flex: 1, padding: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Field id="file-filter" value={query()} onChange={query.set} placeholder="Filter files" />
        </View>
        <Tool
          id="hidden"
          glyph={hidden() ? 'EyeOff' : 'Eye'}
          label={hidden() ? 'Hide hidden files' : 'Show hidden files'}
          onPress={() => hidden.set(!hidden())}
        />
        <Tool
          id="refresh-files"
          glyph="RefreshCw"
          label="Refresh"
          disabled={files.pending()}
          onPress={() => void files.refresh()}
        />
      </View>
      <Label size={13} ink="sub" lines={2}>
        {place.title}
        {path ? ` / ${path}` : ''}
      </Label>
      <Warning message={files.error()} />
      <If
        when={filtered().length}
        else={
          <Empty
            glyph="Folder"
            title={files.pending() ? 'Loading…' : query() ? 'No matches' : 'No files'}
            message=""
          />
        }
      >
        <List
          each={filtered()}
          keyExtractor={(entry) => entry.name}
          estimatedItemSize={52}
          style={{ flex: 1 }}
        >
          {(entry) => (
            <Row
              id={`entry-${entry().name}`}
              glyph={entry().isDirectory ? 'Folder' : entry().isSymlink ? 'Link' : 'FileText'}
              title={entry().name}
              onPress={() =>
                phone.push({
                  session,
                  place,
                  name: entry().isDirectory ? 'directory' : 'preview',
                  path: path ? `${path}/${entry().name}` : entry().name
                })
              }
            />
          )}
        </List>
      </If>
    </View>
  )
}
export function Preview(props: FileProps) {
  const {
    path,
    ctx: { worktree, client }
  } = props
  const wrap = signal(true)
  const file = resource(async (cancel) => {
    const reply = await client.call(
      'files.readPreview',
      { worktree, relativePath: path },
      30000,
      cancel
    )
    if (!record(reply) || typeof reply.content !== 'string') {
      throw new Error('Could not read this file.')
    }
    return {
      content: reply.content,
      image:
        reply.isImage &&
        typeof reply.mimeType === 'string' &&
        /^image\/(png|gif|jpeg|webp|bmp)$/.test(reply.mimeType)
          ? `data:${reply.mimeType};base64,${reply.content}`
          : '',
      binary: !!(reply.isBinary || reply.isImage),
      truncated: reply.truncated === true
    }
  })
  return (
    <If
      when={file.result()}
      else={
        <Body>
          <Warning message={file.error()} />
          <Action
            id="read-again"
            title={file.pending() ? 'Loading…' : 'Try again'}
            disabled={file.pending()}
            onPress={() => void file.refresh()}
          />
        </Body>
      }
    >
      {(data) => (
        <>
          <View
            style={{
              height: 48,
              borderBottomWidth: 1,
              borderColor: colors().divider,
              paddingHorizontal: 12,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6
            }}
          >
            <Label size={13} ink="sub" grow lines={1}>
              {path}
            </Label>
            <If when={!data().binary}>
              <Tool
                id="wrap"
                label="Word wrap"
                glyph="Rows2"
                ink={wrap() ? 'accent' : 'sub'}
                onPress={() => wrap.set(!wrap())}
              />
            </If>
            <Tool
              id="reload"
              label="Refresh"
              glyph="RefreshCw"
              disabled={file.pending()}
              onPress={() => void file.refresh()}
            />
          </View>
          <Warning message={file.error()} />
          <If when={data().truncated}>
            <Label size={13} ink="sub">
              {tr('Preview truncated')}
            </Label>
          </If>
          <If
            when={data().binary}
            else={
              <Editor
                testID="source"
                accessibilityLabel={path}
                value={data().content}
                language={language(path)}
                readOnly
                lineNumbers
                softWrap={wrap()}
                fontSize={13}
                lineHeight={20}
                style={{ flex: 1, backgroundColor: colors().base }}
              />
            }
          >
            <If
              when={data().image}
              else={<Empty title="Binary file" glyph="File" message="Preview unavailable" />}
            >
              <Image testID="preview-image" src={data().image} style={{ flex: 1 }} />
            </If>
          </If>
        </>
      )}
    </If>
  )
}
