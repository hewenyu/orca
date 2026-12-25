/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { View, signal, batch, cleanup } from 'nsh'
import { Action, Label } from '../ui/controls'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { record, errorText } from '../shell/catalog'
import { Line } from './controls'
import { validFont } from './device'

type Source = 'ghostty' | 'kitty'
type Preview = { source: Source; family?: string; size?: number }

export function TerminalTypography(props: ShellProps) {
  const { app } = props
  const device = app.prefs.device
  const loading = signal<Source>()
  const message = signal('')
  const preview = signal<Preview>()
  const controller = new AbortController()
  cleanup(() => controller.abort())

  async function read(source: Source) {
    if (loading()) {
      return
    }
    loading.set(source)
    preview.set(undefined)
    message.set('')
    try {
      const result = await app.client.call(
        'shell.terminalTypography',
        { source },
        15000,
        controller.signal
      )
      if (!record(result)) {
        throw new Error(tr('Could not read terminal settings.'))
      }
      const family = validFont(result.family) ? result.family.trim() : undefined
      const size =
        typeof result.size === 'number' && result.size >= 9 && result.size <= 36
          ? Math.round(result.size)
          : undefined
      if (!family && !size) {
        message.set(
          tr('No supported font settings found in {{name}}.', {
            name: source === 'ghostty' ? 'Ghostty' : 'Kitty'
          })
        )
        return
      }
      preview.set({ source, family, size })
    } catch (error) {
      message.set(errorText(error))
    } finally {
      loading.set(undefined)
    }
  }

  function apply(item: Preview) {
    batch(() => {
      if (item.family) {
        device.choose('terminalFont', item.family)
      }
      if (item.size) {
        device.adjust('terminalSize', item.size)
      }
      preview.set(undefined)
    })
  }

  return (
    <>
      <Line first title="Terminal typography">
        <View class="flex-row items-center" style={{ gap: 8, flexWrap: 'wrap', flexShrink: 1 }}>
          <Action
            icon="Ghost"
            label={tr('Import from Ghostty')}
            testID="import-ghostty"
            disabled={!!loading()}
            busy={loading() === 'ghostty'}
            onPress={() => void read('ghostty')}
          />
          <Action
            icon="Cat"
            label={tr('Import from Kitty')}
            testID="import-kitty"
            disabled={!!loading()}
            busy={loading() === 'kitty'}
            onPress={() => void read('kitty')}
          />
        </View>
      </Line>
      <If when={message()}>
        {(text) => (
          <View style={{ paddingBottom: 10 }}>
            <Label size={12.5} lines={5} ink="muted-foreground">
              {text()}
            </Label>
          </View>
        )}
      </If>
      <If when={preview()}>
        {(item) => (
          <Line
            title={item().source === 'ghostty' ? 'Ghostty' : 'Kitty'}
            description={[item().family, item().size && `${item().size} px`]
              .filter(Boolean)
              .join(' · ')}
          >
            <View class="flex-row items-center" style={{ gap: 8 }}>
              <Action
                variant="ghost"
                label={tr('Cancel')}
                testID="cancel-typography"
                onPress={() => preview.set(undefined)}
              />
              <Action
                primary
                label={tr('Apply')}
                testID="apply-typography"
                onPress={() => apply(item())}
              />
            </View>
          </Line>
        )}
      </If>
    </>
  )
}
