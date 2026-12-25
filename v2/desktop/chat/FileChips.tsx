/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Image, Scroll, View, token } from 'nsh'
import { Icon, Label, Tool, Hint } from '../ui/controls'
import type { ChatProps } from './session'

export function FileChips(props: ChatProps) {
  const { chat } = props
  return (
    <If when={chat.files().length || chat.uploads.uploading()}>
      <Scroll horizontal style={{ height: 37 }}>
        <View class="flex-row items-center" style={{ gap: 5 }}>
          <Each of={chat.files()} key={(f) => f.path}>
            {(item, index) => (
              <View
                class="flex-row items-center bg-muted"
                testID={`chat-attachment-${index()}`}
                tooltip={<Hint text={item().path} />}
                style={{ height: 34, paddingHorizontal: 5, gap: 5, borderRadius: 8, maxWidth: 226 }}
              >
                <If
                  when={item().previewUri}
                  else={<Icon name={item().image ? 'FileImage' : 'File'} />}
                >
                  <Image
                    src={item().previewUri}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 5,
                      backgroundColor: token('background')
                    }}
                  />
                </If>
                <Label size={12}>{item().name}</Label>
                <Tool
                  name="X"
                  testID={`chat-remove-${index()}`}
                  disabled={chat.sending()}
                  label={tr('Remove {{name}}', { name: item().name })}
                  size={11}
                  side={20}
                  onPress={() => chat.uploads.remove(item())}
                />
              </View>
            )}
          </Each>
          <If when={chat.uploads.uploading()}>
            <Label size={12} ink="muted-foreground">
              {tr('Uploading…')}
            </Label>
          </If>
        </View>
      </Scroll>
    </If>
  )
}
