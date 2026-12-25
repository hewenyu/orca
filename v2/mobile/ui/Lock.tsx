/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { cleanup, signal, View } from 'nsh'
import { tr } from '../../desktop/i18n/language'
import type { Screen } from '../navigation'
import { Body, Label, Empty, Field, Action, Warning, Page, notice } from './controls'

export function Lock(props: Screen & { save?: boolean }) {
  const { phone, save } = props
  const { registry } = phone
  const password = signal('')
  const confirm = signal('')
  const error = signal('')
  const erase = signal(false)
  cleanup(() => {
    password.set('')
    confirm.set('')
  })
  async function submit() {
    if (registry.busy()) {
      return
    }
    error.set('')
    try {
      if (erase()) {
        await registry.erase()
        return
      }
      if (save) {
        if (confirm() !== password()) {
          throw new Error('Passphrases do not match.')
        }
        await registry.remember(password())
        phone.back()
      } else {
        await registry.open(password())
      }
    } catch (problem) {
      error.set(notice(problem))
    } finally {
      password.set('')
      confirm.set('')
    }
  }
  return (
    <Page title={tr('Remember computers')} back={save ? phone.back : undefined}>
      <Body>
        <If
          when={erase()}
          else={
            <>
              <Empty
                glyph="Lock"
                title={save ? 'Remember computers' : 'Unlock Sunshine'}
                message={
                  save
                    ? 'Protect saved connections with a passphrase. If you forget it, pair your computers again.'
                    : 'Enter the passphrase you chose on this device.'
                }
              />
              <View style={{ gap: 12 }}>
                <Field
                  id="passphrase"
                  placeholder={save ? 'Passphrase (10+ characters)' : 'Passphrase'}
                  hidden
                  value={password()}
                  onChange={password.set}
                  onSubmit={save ? undefined : () => void submit()}
                />
                <If when={save}>
                  <Field
                    id="repeat"
                    placeholder="Confirm passphrase"
                    hidden
                    value={confirm()}
                    onChange={confirm.set}
                    onSubmit={() => void submit()}
                  />
                </If>
                <Warning message={error()} />
                <Action
                  primary
                  id="unlock"
                  title={registry.busy() ? 'Please wait…' : save ? 'Save' : 'Unlock'}
                  disabled={registry.busy() || !password()}
                  onPress={() => void submit()}
                />
                <If when={!save}>
                  <Action
                    id="forgot"
                    title="Forgot passphrase?"
                    onPress={() => erase.set(true)}
                    disabled={registry.busy()}
                  />
                </If>
              </View>
            </>
          }
        >
          <Empty
            glyph="TriangleAlert"
            title="Forget all computers?"
            message="This removes saved connections from this device. Revoke access on your computer in Settings → Mobile."
          />
          <Warning message={error()} />
          <Action
            id="erase"
            title="Forget all computers"
            disabled={registry.busy()}
            onPress={() => void submit()}
          />
          <Action
            id="cancel"
            title="Cancel"
            primary
            disabled={registry.busy()}
            onPress={() => erase.set(false)}
          />
        </If>
      </Body>
    </Page>
  )
}

export function Unavailable(props: Screen) {
  const { phone } = props
  return (
    <Page title="Sunshine">
      <Body>
        <Empty
          glyph="Lock"
          title="Couldn't open saved computers"
          message="Check available device storage and try again."
        />
        <Label ink="sub" center>
          {tr('Saved computers are still locked.')}
        </Label>
        <Action title="Try again" primary onPress={() => void phone.registry.load()} />
      </Body>
    </Page>
  )
}
