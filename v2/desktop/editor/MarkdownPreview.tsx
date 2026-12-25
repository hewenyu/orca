/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, effect, Scroll, View, Text, signal, type Signal, type ViewRef } from 'nsh'
import { Input, TextView } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Geist, Label, Tool } from '../ui/controls'
import { tint } from '../ui/surfaces'
import type { FindMode } from './Code'
import { findInPreview, outline } from './preview-search'
import { editorAppearance } from './appearance'
import { uiScale } from '../settings/device'

export function MarkdownPreview(props: ShellProps & { value: string; find: Signal<FindMode> }) {
  const colors = editorAppearance(props.app)
  const query = signal('')
  const cursor = signal(0)
  const nodes = new Map<number, ViewRef>()
  let match: ViewRef | undefined
  const doc = computed(() => TextView.parse(props.value, { math: true, html: false, alerts: true }))
  const headings = computed(() => outline(doc()))
  const current = computed(() =>
    findInPreview(
      doc(),
      props.find() ? query() : '',
      cursor(),
      colors().inverse ? colors().inset : undefined
    )
  )
  const count = () => current().hits.length
  const scale = (px: number) => Math.round(px * uiScale())
  const size = () => scale(14)
  function reveal(index: number) {
    nodes.get(index)?.reveal({ vertical: 'start', animated: false })
  }
  effect(() => {
    const index = current().hits[cursor()]
    if (index == null) {
      return
    }
    match = undefined
    const timer = setTimeout(() => {
      if (match) {
        match.reveal({ vertical: 'center', animated: false })
      } else {
        reveal(index)
      }
    }, 16)
    return () => clearTimeout(timer)
  })
  function move(delta: number) {
    if (count()) {
      cursor.update((i) => (i + delta + count()) % count())
    }
  }
  function choose() {
    props.app.run(
      Menu.popup(
        headings().map(({ level, title, index }) => ({
          label: '  '.repeat(level - 1) + title,
          onSelect: () => reveal(index)
        }))
      )
    )
  }
  return (
    <View class="flex-1 min-h-0">
      <View
        class="flex-row items-center"
        style={{
          backgroundColor: colors().background,
          borderBottomWidth: 1,
          borderColor: colors().border,
          paddingHorizontal: 8,
          gap: 4,
          minHeight: 30
        }}
      >
        <Tool
          palette={colors()}
          label={tr('Outline')}
          name="ListTree"
          testID="markdown-outline"
          disabled={!headings().length}
          onPress={choose}
        />
        <If
          when={props.find()}
          else={
            <Tool
              palette={colors()}
              label={tr('Find')}
              name="Search"
              testID="markdown-search"
              onPress={() => props.find.set('find')}
            />
          }
        >
          <Input
            autoFocus
            testID="markdown-query"
            value={query()}
            placeholder={tr('Find')}
            onChange={(e) => {
              cursor.set(0)
              query.set(e.value)
            }}
            onSubmit={() => move(1)}
            style={{
              flex: 1,
              minWidth: 0,
              maxWidth: 340,
              fontFamily: Geist,
              fontSize: scale(12),
              paddingHorizontal: 7,
              height: 25,
              color: colors().foreground,
              placeholderColor: colors().muted,
              backgroundColor: colors().inset,
              borderWidth: 1,
              borderRadius: 6,
              borderColor: colors().border
            }}
          />
          <Label size={11} color={colors().muted}>
            {`${count() ? cursor() + 1 : 0}/${count()}`}
          </Label>
          <Tool
            palette={colors()}
            label={tr('Previous match')}
            name="ArrowUp"
            side={23}
            onPress={() => move(-1)}
          />
          <Tool
            palette={colors()}
            label={tr('Next match')}
            name="ArrowDown"
            side={23}
            testID="markdown-next"
            onPress={() => move(1)}
          />
          <Tool
            palette={colors()}
            label={tr('Close find')}
            name="X"
            side={23}
            onPress={() => props.find.set(null)}
          />
        </If>
      </View>
      <Scroll
        class="flex-1"
        testID="markdown-preview"
        style={{ backgroundColor: colors().background }}
      >
        <View
          class="items-center"
          style={{ paddingHorizontal: 24, paddingBottom: 40, paddingTop: 12 }}
        >
          <View style={{ width: '100%', maxWidth: size() * 60, gap: 12 }}>
            <Each of={current().document.blocks}>
              {(block, index) => (
                <View ref={(node) => nodes.set(index(), node)}>
                  <TextView
                    selectable
                    document={{
                      blocks: [block()],
                      footnotes:
                        index() === doc().blocks.length - 1
                          ? current().document.footnotes
                          : undefined
                    }}
                    renderCustom={(node) =>
                      node.name === 'syntax' ? (
                        <Text
                          style={{
                            fontFamily: 'monospace',
                            color: node.attributes?.color,
                            fontSize: size() - 1
                          }}
                        >
                          {node.text}
                        </Text>
                      ) : (
                        <Text
                          ref={(element) => {
                            match = element
                          }}
                          style={{
                            backgroundColor: tint(colors().highlight, colors().background, 44),
                            color: colors().foreground,
                            fontFamily: node.attributes?.font === 'mono' ? 'monospace' : Geist,
                            fontSize: size(),
                            fontWeight: 600,
                            textDecorationLine: 'underline'
                          }}
                        >
                          {node.text}
                        </Text>
                      )
                    }
                    styles={{
                      root: {
                        fontFamily: Geist,
                        fontSize: size(),
                        lineHeight: Math.round(size() * 1.64),
                        color: colors().foreground
                      },
                      heading: { color: colors().foreground },
                      link: { color: colors().link },
                      code: { color: colors().foreground, backgroundColor: colors().inset },
                      listMarker: { color: colors().muted },
                      heading1: {
                        fontSize: scale(25),
                        fontWeight: 650,
                        lineHeight: scale(35),
                        marginTop: 10
                      },
                      heading2: {
                        fontSize: scale(20),
                        fontWeight: 600,
                        lineHeight: scale(30),
                        marginTop: 8
                      },
                      heading3: {
                        fontSize: scale(17),
                        fontWeight: 600,
                        lineHeight: scale(25),
                        marginTop: 6
                      },
                      paragraph: { lineHeight: Math.round(size() * 1.64) },
                      codeBlock: {
                        borderRadius: 8,
                        padding: 12,
                        borderWidth: 1,
                        borderColor: colors().border,
                        backgroundColor: colors().inset
                      },
                      codeBlockCode: {
                        color: colors().foreground,
                        fontSize: size() - 1,
                        lineHeight: Math.round(size() * 1.48),
                        fontFamily: 'monospace'
                      },
                      blockquote: {
                        borderLeftWidth: 3,
                        borderColor: colors().muted,
                        padding: 12,
                        backgroundColor: colors().quote,
                        color: colors().muted
                      },
                      highlight: {
                        backgroundColor: tint(colors().highlight, colors().background, 20),
                        color: colors().foreground
                      }
                    }}
                  />
                </View>
              )}
            </Each>
          </View>
        </View>
      </Scroll>
    </View>
  )
}
