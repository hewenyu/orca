/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Text, View, platform, token } from 'nsh'
import { formatKeybinding } from '../../../src/shared/keybindings/formatting'
import { uiScale, uiFamily } from '../settings/device'
import Geist from './Geist-Variable.woff2'

export function ShortcutKeyCombo(props: { binding: string; large?: boolean; inverse?: boolean }) {
  const mac = platform.os === 'macos'
  const keys = () =>
    formatKeybinding(props.binding, mac ? 'darwin' : platform.os === 'windows' ? 'win32' : 'linux')
  const color = () => token(props.inverse ? 'background' : 'muted-foreground')
  return (
    <View class="flex-row items-center" style={{ gap: 3, flexShrink: 0 }}>
      <Each of={keys()}>
        {(key, index) => (
          <View class="flex-row items-center" style={{ gap: 3 }}>
            <If when={!mac && index() > 0 && key() !== keys()[0]}>
              <Text style={{ color: color(), fontSize: 10 * uiScale() }}>+</Text>
            </If>
            <View
              class="items-center justify-center"
              style={{
                height: (props.large ? 23 : 18) * uiScale(),
                minWidth: (props.large ? 23 : 17) * uiScale(),
                paddingHorizontal: props.large ? 6 : 4,
                borderRadius: 4,
                borderWidth: 1,
                borderColor: props.inverse ? token('ring') : token('border'),
                backgroundColor: props.inverse ? 'transparent' : token('muted')
              }}
            >
              <Text
                style={{
                  color: color(),
                  fontFamily: uiFamily() || Geist,
                  fontWeight: 500,
                  fontSize: (props.large ? 12 : 11) * uiScale()
                }}
              >
                {!mac && key() === '⇧' ? 'Shift' : key()}
              </Text>
            </View>
          </View>
        )}
      </Each>
    </View>
  )
}
