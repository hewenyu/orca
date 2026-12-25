/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Image, View, Scroll, computed, token } from 'nsh'
import { Label, Icon, Action } from '../ui/controls'
import type { BufferModel } from './buffers'
import type { ShellProps } from '../shell/desktop'

function rows(source: string, delimiter: string) {
  const result: string[][] = []
  let field = ''
  let row: string[] = []
  let quoted = false
  for (let i = 0; i < source.length && result.length <= 500; i++) {
    const c = source[i]
    if (c === '"' && (quoted || !field)) {
      if (quoted && source[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = !quoted
      }
    } else if (!quoted && (c === delimiter || c === '\n' || c === '\r')) {
      row.push(field)
      field = ''
      if (c !== delimiter) {
        result.push(row)
        row = []
        if (c === '\r' && source[i + 1] === '\n') {
          i++
        }
      }
    } else {
      field += c
    }
  }
  if (field || row.length) {
    result.push([...row, field])
  }
  return result
}
export function TablePreview(props: { value: string; delimiter: string }) {
  const contents = computed(() => rows(props.value, props.delimiter))
  const columns = computed(() => Math.max(0, ...contents().map((row) => row.length)))
  return (
    <View class="flex-1" testID="csv-preview">
      <If when={contents().length > 500 || columns() > 30}>
        <Label ink="muted-foreground" size={11}>
          {tr('Preview limited to 500 rows and 30 columns. Open source for the complete file.')}
        </Label>
      </If>
      <Scroll horizontal class="flex-1">
        <Scroll class="flex-1">
          <Each of={contents().slice(0, 500)}>
            {(row, i) => (
              <View
                class="flex-row"
                style={{ height: 29, backgroundColor: token(i() === 0 ? 'muted' : 'background') }}
              >
                <Each of={row().slice(0, 30)}>
                  {(field) => (
                    <View
                      class="justify-center"
                      style={{
                        width: 148,
                        borderBottomWidth: 1,
                        borderRightWidth: 1,
                        borderColor: token('border'),
                        paddingHorizontal: 9
                      }}
                    >
                      <Label size={12} weight={i() === 0 ? 600 : 400}>
                        {field()}
                      </Label>
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </Scroll>
      </Scroll>
    </View>
  )
}

export function BinaryPreview(props: ShellProps & { doc: BufferModel }) {
  const { app, doc } = props
  return (
    <View
      class="flex-1 items-center justify-center gap-3"
      style={{ padding: 16 }}
      testID="binary-preview"
    >
      <If
        when={doc.format() === 'image' && doc.image()}
        else={
          <View class="items-center gap-2">
            <Icon name={doc.format() === 'binary' ? 'File' : 'Play'} size={28} />
            <Label weight={600}>
              {doc.format() === 'binary'
                ? tr('Binary file')
                : doc.format() === 'video'
                  ? tr('Video file')
                  : tr('Audio file')}
            </Label>
          </View>
        }
      >
        <Image
          src={doc.image()}
          style={{ width: '100%', flex: 1, objectFit: 'contain' }}
          testID="image-preview"
        />
      </If>
      <Label lines={2} size={12} ink="muted-foreground">
        {tr('{{path}}   ·   {{count}} bytes', {
          path: doc.source.relativePath,
          count: doc.size() ?? 0
        })}
      </Label>
      <Action
        label={tr('Show in file manager')}
        onPress={() =>
          app.run(app.client.call('shell.openInFileManager', { path: doc.source.fileId }))
        }
      />
    </View>
  )
}
