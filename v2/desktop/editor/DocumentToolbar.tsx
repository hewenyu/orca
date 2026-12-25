/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { View, Text } from 'nsh'
import { Tool } from '../ui/controls'
import { tr } from '../i18n/language'
import type { BufferModel } from './buffers'
import type { editorAppearance } from './appearance'

export type Mode = 'code' | 'rich' | 'preview' | 'table' | 'compare'
export function DocumentToolbar(props: {
  doc: BufferModel
  mode: Mode
  colors: ReturnType<typeof editorAppearance>
  narrow: boolean
  markdown: boolean
  table: boolean
  show: (mode: Mode) => void
  reload: () => void
  save: () => void
  compare: () => void
  menu: () => void
}) {
  const { doc, colors, markdown, table, show, save, reload } = props
  return (
    <View
      class="flex-row items-center"
      style={{
        height: 26,
        backgroundColor: colors().background,
        paddingHorizontal: 7,
        gap: 2
      }}
    >
      <Text
        style={{
          fontSize: 11,
          fontFamily: 'monospace',
          color: colors().muted,
          textOverflow: 'ellipsis-start',
          flex: 1,
          minWidth: 0,
          numberOfLines: 1,
          userSelect: 'text'
        }}
      >
        {doc.source.fileId}
      </Text>
      <If when={doc.dirty()}>
        <Tool
          palette={colors()}
          name="Save"
          side={22}
          label={doc.saving() ? tr('Saving…') : tr('Save')}
          size={14}
          testID="save"
          disabled={doc.saving()}
          onPress={save}
        />
      </If>
      <If when={!props.narrow}>
        <Tool
          palette={colors()}
          name="RefreshCw"
          side={22}
          label={tr('Reload')}
          size={13}
          testID="reload"
          disabled={doc.saving()}
          onPress={reload}
        />
      </If>
      <If when={doc.format() === 'text'}>
        <View
          class="flex-row items-center"
          style={{
            height: 22,
            backgroundColor: colors().activeLine,
            borderRadius: 7,
            overflow: 'hidden'
          }}
        >
          <Tool
            palette={colors()}
            name={markdown ? 'Code' : 'FileText'}
            size={13}
            side={22}
            label={tr('Source')}
            testID="source-mode"
            active={props.mode === 'code'}
            onPress={() => show('code')}
          />
          <If when={markdown}>
            <Tool
              palette={colors()}
              name="Pencil"
              size={13}
              side={22}
              label={tr('Rich text')}
              testID="rich-mode"
              active={props.mode === 'rich'}
              onPress={() => show('rich')}
            />
            <Tool
              palette={colors()}
              name="Eye"
              size={13}
              side={22}
              label={tr('Preview')}
              testID="preview-mode"
              active={props.mode === 'preview'}
              onPress={() => show('preview')}
            />
          </If>
          <If when={table}>
            <Tool
              palette={colors()}
              name="Table"
              size={13}
              side={22}
              label={tr('Table')}
              active={props.mode === 'table'}
              onPress={() => show('table')}
            />
          </If>
          <Tool
            palette={colors()}
            name="GitCompareArrows"
            size={13}
            side={22}
            label={tr('Compare changes')}
            testID="compare"
            active={props.mode === 'compare'}
            onPress={() => props.compare()}
          />
        </View>
      </If>
      <Tool
        palette={colors()}
        name="Ellipsis"
        size={13}
        side={22}
        label={tr('Editor options')}
        testID="editor-options"
        onPress={() => props.menu()}
      />
    </View>
  )
}
