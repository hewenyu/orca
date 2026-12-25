/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { signal, View, Text } from 'nsh'
import { tr } from '../../desktop/i18n/language'
import { colors, Row } from '../ui/controls'

export function PromptOption(p: {
  id: string
  title: string
  subtitle?: string
  preview?: string
  selected?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const open = signal(false)
  return (
    <View>
      <Row
        full
        id={p.id}
        title={p.title}
        subtitle={p.subtitle}
        selected={p.selected}
        disabled={p.disabled}
        onPress={p.onPress}
      />
      <If when={p.preview}>
        {(text) => (
          <View>
            <Row
              full
              id={`preview-${p.id}`}
              glyph={open() ? 'EyeOff' : 'Eye'}
              title={tr(open() ? 'Hide preview' : 'Show preview')}
              ink="accent"
              onPress={() => open.set(!open())}
            />
            <If when={open()}>
              <View style={{ padding: 14, backgroundColor: colors().raised }}>
                <Text
                  testID={`content-${p.id}`}
                  style={{
                    color: colors().ink,
                    fontSize: 14,
                    fontFamily: 'monospace',
                    lineHeight: 20
                  }}
                >
                  {text()}
                </Text>
              </View>
            </If>
          </View>
        )}
      </If>
    </View>
  )
}
