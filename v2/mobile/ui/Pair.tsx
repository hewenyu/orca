/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { Clipboard, Keyboard, View, cleanup, host, signal } from 'nsh'
import { Haptics, isAvailable } from 'nsh/mobile'
import { tr } from '../../desktop/i18n/language'
import type { Route, Screen } from '../navigation'
import { destination } from '../transport/address'
import type { Peer } from '../transport/handshake'
import { invitation } from '../transport/pairing'
import { Action, Body, Empty, Field, Group, Label, Page, Row, Warning, notice } from './controls'

export function Intro(props: Screen) {
  const { phone } = props
  return (
    <Body>
      <Empty
        glyph="Laptop"
        title="Connect your computer"
        message="Open Sunshine on your computer, then Settings → Mobile."
      />
      <View style={{ gap: 10 }}>
        <Action
          id="scan"
          title="Scan code"
          glyph="ScanLine"
          primary
          onPress={() => phone.push({ name: 'pair', source: 'scan' })}
        />
        <Action
          id="paste"
          title="Paste code"
          glyph="Clipboard"
          onPress={() => phone.push({ name: 'pair', source: 'paste' })}
        />
      </View>
    </Body>
  )
}

export function Pair(props: Screen & { route: Extract<Route, { name: 'pair' }> }) {
  const { phone, route } = props
  const { registry } = phone
  const entry = signal('')
  const error = signal(route.problem ?? '')
  const reading = signal(false)
  const candidate = signal<Peer | undefined>(route.peer)
  const scanning = signal(route.source === 'scan')
  const busy = () => reading() || registry.busy()
  let live = true
  cleanup(() => {
    live = false
    entry.set('')
    candidate.set(undefined)
  })
  function review(raw: string) {
    if (!live || registry.busy()) {
      return
    }
    error.set('')
    try {
      const next = invitation(raw)
      Keyboard.dismiss()
      candidate.set(next)
      entry.set('')
    } catch {
      error.set('Use a mobile pairing code from Settings → Mobile.')
    }
  }
  async function read() {
    if (busy()) {
      return
    }
    reading.set(true)
    error.set('')
    try {
      if (scanning()) {
        if (!host.available()) {
          error.set('Use your camera app to scan the QR code, then open the link in Sunshine.')
          return
        }
        const result = await host.call<unknown>(
          'scanPairingCode',
          { title: tr('Scan code'), cancel: tr('Cancel') },
          { timeout: 0 }
        )
        if (typeof result === 'string' && result) {
          review(result)
        }
      } else {
        const value = await Clipboard.readText()
        if (value) {
          review(value)
        }
      }
    } catch {
      error.set(
        scanning()
          ? 'Allow the camera to scan, or paste the code.'
          : 'Paste your code into the field.'
      )
    } finally {
      reading.set(false)
    }
  }
  if (route.source === 'scan') {
    void read()
  }
  async function accept() {
    const peer = candidate()
    if (!peer || busy()) {
      return
    }
    error.set('')
    try {
      await registry.accept(peer)
      if (isAvailable) {
        Haptics.notification('success')
      }
      if (live) {
        phone.root()
      }
    } catch (problem) {
      if (isAvailable) {
        Haptics.notification('error')
      }
      error.set(notice(problem))
    }
  }
  return (
    <Page title={tr('Connect your computer')} back={phone.back}>
      <Body>
        <If
          when={candidate()}
          else={
            <If
              when={scanning()}
              else={
                <>
                  <Label ink="sub">
                    {tr('Copy the code shown under the QR on your computer.')}
                  </Label>
                  <Field
                    id="ticket"
                    placeholder="Pairing code"
                    value={entry()}
                    hidden
                    onChange={entry.set}
                    onSubmit={() => review(entry())}
                  />
                  <Warning message={error()} />
                  <Action
                    id="review"
                    primary
                    title={entry() ? 'Continue' : 'Paste code'}
                    glyph={entry() ? 'ArrowRight' : 'Clipboard'}
                    disabled={busy()}
                    onPress={() => {
                      if (entry()) {
                        review(entry())
                      } else {
                        void read()
                      }
                    }}
                  />
                  <Action
                    id="change-scan"
                    title="Scan code"
                    glyph="ScanLine"
                    disabled={busy()}
                    onPress={() => {
                      Keyboard.dismiss()
                      scanning.set(true)
                      void read()
                    }}
                  />
                </>
              }
            >
              <Empty
                title="Scan code"
                glyph="QrCode"
                message="Open Sunshine on your computer, then Settings → Mobile."
              />
              <Warning message={error()} />
              <If when={host.available()}>
                <Action
                  id="scan-again"
                  primary
                  disabled={busy()}
                  title={reading() ? 'Scanning…' : 'Scan code'}
                  onPress={() => void read()}
                />
              </If>
              <Action
                id="change-paste"
                title="Paste code"
                glyph="Clipboard"
                disabled={busy()}
                onPress={() => {
                  scanning.set(false)
                  error.set('')
                }}
              />
            </If>
          }
        >
          {(peer) => (
            <>
              <Empty
                title="Connect to this computer?"
                glyph="ShieldCheck"
                message="Continue only if you generated this code on your own computer."
              />
              <Group>
                <Row
                  id="confirm-address"
                  glyph="Laptop"
                  title={destination(peer().endpoint)}
                  subtitle={tr('End-to-end encrypted')}
                />
                <Row
                  glyph="KeyRound"
                  title={tr('Host key')}
                  subtitle={`${peer().publicKeyB64.slice(0, 12)}…${peer().publicKeyB64.slice(-9)}`}
                />
              </Group>
              <Warning message={error()} />
              <Action
                id="confirm-host"
                title={registry.busy() ? 'Connecting…' : 'Connect'}
                primary
                disabled={busy()}
                onPress={() => void accept()}
              />
              <Action id="cancel-host" title="Cancel" disabled={busy()} onPress={phone.back} />
            </>
          )}
        </If>
      </Body>
    </Page>
  )
}
