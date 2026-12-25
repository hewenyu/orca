/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { View, token } from 'nsh'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Action, Icon, Label } from '../ui/controls'
export function PhoneBanner(props: ShellProps & { handle: string }) {
  const { app } = props
  const { phone } = app
  return (
    <If when={phone.get(props.handle)}>
      {(row) => (
        <View
          testID={row().driving ? 'phone-driving' : 'phone-size'}
          style={{
            gap: 9,
            padding: 12,
            marginVertical: 6,
            borderColor: token('border'),
            borderWidth: 1,
            borderRadius: 11,
            backgroundColor: token('panel')
          }}
        >
          <View class="flex-row items-center" style={{ gap: 8 }}>
            <Icon name="Smartphone" size={16} />
            <Label weight={600} lines={2}>
              {tr(row().driving ? 'Your phone is in control' : 'Still sized for your phone')}
            </Label>
          </View>
          <Label ink="muted-foreground" lines={3}>
            {tr(
              row().driving
                ? 'Desktop typing is paused. Output keeps streaming.'
                : 'Your phone session ended. Restore to fit this window.'
            )}
          </Label>
          <View class="flex-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <Action
              testID="phone-restore"
              primary
              label={tr(row().driving ? 'Take back' : 'Restore')}
              disabled={phone.pending()}
              onPress={() => app.run(phone.takeBack(row()))}
            />
            <If when={phone.matching(row()).length > 1}>
              <Action
                testID="phone-restore-all"
                label={tr(row().driving ? 'Take back all' : 'Restore all')}
                disabled={phone.pending()}
                onPress={() => app.run(phone.takeBack(row(), true))}
              />
            </If>
          </View>
        </View>
      )}
    </If>
  )
}
