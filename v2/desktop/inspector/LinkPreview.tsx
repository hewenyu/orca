/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { computed, effect, signal, token, View } from 'nsh'
import { Button } from 'nsh/base'
import { z } from 'zod'
import { tr } from '../i18n/language'
import { Icon, Label } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import { openPage, webAddress } from './external'
import { linksInMessage } from './link-previews'

const result = z.object({
  kind: z.literal('page'),
  preview: z.object({
    url: z.string(),
    title: z.string().nullable(),
    description: z.string().nullable(),
    siteName: z.string().nullable()
  })
})

export function LinkPreview(props: ShellProps & { url: string }) {
  const { app } = props
  const page = signal<z.infer<typeof result>['preview']>()
  effect(() => {
    const url = props.url
    page.set(undefined)
    if (!app.prefs.device.flag('linkPreviews') || !webAddress(url)) {
      return
    }
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      void app.client
        .call('linkPreview.get', { url }, 15000, ctrl.signal)
        .then((value) => {
          const data = result.safeParse(value).data
          if (!ctrl.signal.aborted && data && webAddress(data.preview.url)) {
            page.set(data.preview)
          }
        })
        .catch(() => undefined)
    }, 450)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  })
  return (
    <If when={page()}>
      {(detail) => (
        <View
          testID="link-preview"
          class="bg-popover"
          style={{
            padding: 12,
            gap: 5,
            borderRadius: 10,
            borderColor: token('border'),
            borderWidth: 1
          }}
        >
          <Label size={13} weight={600} lines={2}>
            {detail().title || detail().siteName || tr('Link preview')}
          </Label>
          <If when={detail().description}>
            <Label lines={3} size={12} ink="muted-foreground">
              {detail().description}
            </Label>
          </If>
          <Label size={11} ink="muted-foreground">
            {detail().url}
          </Label>
        </View>
      )}
    </If>
  )
}

export function ChatLinks(props: ShellProps & { text: string }) {
  const links = computed(() => linksInMessage(props.text))
  const hovered = signal('')
  return (
    <If when={links().length}>
      <View style={{ gap: 4 }}>
        <Each of={links()} key={(url) => url}>
          {(url) => (
            <View onMouseEnter={() => hovered.set(url())} onMouseLeave={() => hovered.set('')}>
              <Button
                class="flex-row items-center"
                testID="chat-web-link"
                onPress={() => props.app.run(openPage(url()))}
                style={{ paddingHorizontal: 6, paddingVertical: 4, gap: 6, borderRadius: 6 }}
                hoverStyle={{ backgroundColor: token('hover') }}
              >
                <Icon name="Globe" size={13} />
                <Label ink="muted-foreground" size={12} grow>
                  {url()}
                </Label>
                <Icon name="ExternalLink" size={12} />
              </Button>
              <If when={hovered() === url()}>
                <LinkPreview app={props.app} url={url()} />
              </If>
            </View>
          )}
        </Each>
      </View>
    </If>
  )
}
