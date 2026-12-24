/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { Scroll, Text, View, signal, effect, token, type ScrollRef } from 'nsh'
import type { ShellProps } from '../shell/desktop'
import { record, errorText } from '../shell/catalog'
import { Label } from '../ui/controls'
import type { Tab } from './layout'
export function FilePreview(props: ShellProps & { tab: Tab }) {
  const app = props.app
  const text = signal('')
  const scroll = signal<ScrollRef>()
  const message = signal('')
  const path = () =>
    app.dock.layout()?.editorFiles.find((file) => file.filePath === props.tab.entityId)
      ?.relativePath
  effect(() => {
    const id = app.catalog.activeId()
    const relativePath = path()
    if (!relativePath || !id) {
      return
    }
    const controller = new AbortController()
    text.set('')
    message.set('')
    void app.client
      .call('files.read', { worktree: `id:${id}`, relativePath }, 30000, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          return
        }
        if (!record(result) || typeof result.content !== 'string') {
          message.set('No text preview available.')
          return
        }
        text.set(result.content)
        if (result.truncated) {
          message.set('Showing the beginning of this file.')
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          message.set(errorText(e))
        }
      })
    return () => controller.abort()
  })
  effect(() => {
    const ref = scroll()
    const line = app.line()
    if (ref && text() && line && path() === app.file()) {
      const timer = setTimeout(
        () => ref.scrollTo({ y: Math.max(0, line - 4) * 20, animated: false }),
        1
      )
      return () => clearTimeout(timer)
    }
  })
  return (
    <View class="flex-1 bg-background" style={{ padding: 12, gap: 8 }}>
      <Label size={12} ink="muted-foreground">
        {path() ?? props.tab.entityId}
      </Label>
      <If when={message()}>
        <Label ink="notice">{message()}</Label>
      </If>
      <Scroll class="flex-1" ref={(node) => scroll.set(node)}>
        <Text
          style={{
            userSelect: 'text',
            fontFamily: 'monospace',
            fontSize: 13,
            lineHeight: 20,
            color: token('foreground')
          }}
        >
          {text()}
        </Text>
      </Scroll>
    </View>
  )
}
