/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Scroll, View, token } from 'nsh'
import { Application } from 'nsh/desktop'
import { Action, Label } from '../ui/controls'
import type { Documents } from './buffers'

export function Quit(props: { documents: Documents }) {
  const docs = props.documents
  return (
    <If when={docs.exiting()}>
      <View
        class="absolute inset-0 items-center justify-center"
        style={{ backgroundColor: '#00000088', zIndex: 100 }}
      >
        <View
          class="bg-panel"
          style={{
            width: 440,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: token('border'),
            padding: 22,
            gap: 14
          }}
        >
          <Label size={16} weight={600}>
            {tr('Quit with unsaved changes?')}
          </Label>
          <Label lines={3}>
            {tr('Closing Sunshine will discard unsaved edits, review comments and chat drafts.')}
          </Label>
          <Scroll style={{ maxHeight: 144 }}>
            <Each of={[...docs.dirty(), ...docs.otherEdits()]}>
              {(path) => (
                <Label size={12} lines={2} ink="muted-foreground">
                  {path()}
                </Label>
              )}
            </Each>
          </Scroll>
          <View class="flex-row justify-end items-center gap-2">
            <Action
              testID="cancel-quit"
              label={tr('Keep editing')}
              onPress={() => {
                docs.exiting.set(false)
                Application.cancelQuitRequest()
              }}
            />
            <Action
              danger
              disabled={docs.pendingWrites()}
              label={docs.pendingWrites() ? tr('Finishing…') : tr('Discard and quit')}
              onPress={() => {
                if (!docs.pendingWrites()) {
                  Application.quit()
                }
              }}
            />
          </View>
        </View>
      </View>
    </If>
  )
}
