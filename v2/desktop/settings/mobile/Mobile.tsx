/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Clipboard, View, signal, cleanup } from 'nsh'
import { tr } from '../../i18n/language'
import type { ShellProps } from '../../shell/desktop'
import { record } from '../../shell/records'
import { Action, Badge, Label, Tool } from '../../ui/controls'
import { EditValue } from '../EditValue'
import { Title, Group, Line, Toggle, Pick } from '../controls'
import { pairing } from './pairing'
import { Code } from './Code'

const choices = [
  { value: 'none', label: 'Keep at phone size (default)' },
  { value: '60000', label: 'After 1 minute' },
  { value: '300000', label: 'After 5 minutes' },
  { value: '1800000', label: 'After 30 minutes' }
]
function Sizing(props: ShellProps) {
  const { app } = props
  const value = signal('')
  const saving = signal(true)
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  async function fit(next?: string) {
    saving.set(true)
    try {
      const result = await app.client.call(
        next ? 'terminal.setAutoRestoreFit' : 'terminal.getAutoRestoreFit',
        next ? { ms: next === 'none' ? null : Number(next) } : {},
        15000,
        ctrl.signal
      )
      if (!record(result) || (result.ms !== null && typeof result.ms !== 'number')) {
        throw new Error(tr('Could not load terminal settings.'))
      }
      if (!ctrl.signal.aborted) {
        value.set(result.ms === null ? 'none' : String(result.ms))
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        app.fail(e)
      }
    } finally {
      if (!ctrl.signal.aborted) {
        saving.set(false)
      }
    }
  }
  void fit()
  return (
    <Group>
      <Line
        first
        title="Terminal size after leaving mobile"
        description="Keep the phone size to avoid reflow or restore the desktop size. Use Restore or Restore all on the banner to resize later."
      >
        <If
          when={value()}
          else={
            <Action
              testID="fit-retry"
              label={tr(saving() ? 'Loading…' : 'Retry')}
              disabled={saving()}
              onPress={() => void fit()}
            />
          }
        >
          <Pick
            id="mobile-fit"
            value={value()}
            choices={choices}
            disabled={saving()}
            change={(n) => void fit(n)}
          />
        </If>
      </Line>
    </Group>
  )
}
function Identity(props: ShellProps) {
  const { app } = props
  const machine = signal('')
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  void app.client
    .call('status.get', {}, 15000, ctrl.signal)
    .then((value) => {
      if (!ctrl.signal.aborted && record(value) && typeof value.machineName === 'string') {
        machine.set(value.machineName)
      }
    })
    .catch((e) => {
      if (!ctrl.signal.aborted) {
        app.fail(e)
      }
    })
  const pins = app.prefs.pins
  return (
    <Group>
      <Toggle
        first
        id="mobile-button"
        title="Show Sunshine Mobile button"
        description="Show the Sunshine Mobile shortcut in the sidebar."
        checked={pins().includes('mobile')}
        onChange={(show) => {
          pins.update((list) =>
            show
              ? [...list.filter((p) => p !== 'mobile'), 'mobile']
              : list.filter((p) => p !== 'mobile')
          )
          if (show) {
            app.prefs.rail.set(true)
          }
        }}
      />
      <Line
        stack
        title="Machine name"
        description="Leave this blank to use the computer’s own name."
      >
        <EditValue
          id="mobile-machine"
          value={app.settings.text('machineName')}
          placeholder={machine()}
          disabled={app.settings.saving('machineName')}
          save={(name) => app.settings.save({ machineName: name.trim() })}
        />
      </Line>
    </Group>
  )
}
export function Mobile(props: ShellProps) {
  const { app } = props
  const p = pairing(app)
  return (
    <>
      <Title title="Mobile" subtitle="Control terminals and agents from your phone." />
      <Identity app={app} />
      <Group
        title="Pair a phone"
        note="Generate a QR code, then scan it in Sunshine Mobile under Pair Desktop."
      >
        <If
          when={p.managed()}
          else={
            <Line
              first
              title="Connection"
              description="Phone must be on this Wi-Fi or connected through Tailscale. No account needed."
            >
              <Badge label="LAN" />
            </Line>
          }
        >
          <Toggle
            first
            id="mobile-access"
            title="Allow mobile access over LAN"
            description="Only enable on a trusted network. Turning this off disconnects phones and stops pairing."
            checked={p.enabled()}
            disabled={p.loading() || p.changing() || p.issuing() || (!p.enabled() && !p.address())}
            onChange={(value) => void p.setAccess(value)}
          />
        </If>
        <Line
          title="This computer’s address"
          description={
            p.options().length
              ? 'The phone must be able to reach this address on Tailscale or Wi-Fi.'
              : p.loading()
                ? 'Loading…'
                : 'No network address available. Connect to Wi-Fi or Tailscale, then refresh.'
          }
        >
          <View class="flex-row items-center" style={{ gap: 6, flexWrap: 'wrap' }}>
            <If when={p.options().length || p.address()}>
              <Pick
                id="mobile-address"
                literal
                value={p.address()}
                choices={p.options()}
                change={p.select}
                disabled={
                  p.changing() || p.issuing() || !!p.ticket() || (p.managed() && p.enabled())
                }
              />
            </If>
            <Tool
              name="RefreshCw"
              testID="mobile-refresh"
              label={tr('Refresh')}
              disabled={p.loading() || p.changing() || p.issuing() || !!p.ticket()}
              onPress={() => void p.load()}
            />
          </View>
        </Line>
        <If when={p.issue()}>
          <View style={{ paddingVertical: 10 }}>
            <Label lines={6} ink="destructive">
              {p.issue()}
            </Label>
          </View>
        </If>
        <View style={{ paddingVertical: 14, gap: 13 }}>
          <If
            when={p.ticket()}
            else={
              <View class="flex-row">
                <Action
                  label={tr('Generate QR code')}
                  busy={p.issuing()}
                  icon="QrCode"
                  primary
                  testID="generate-qr"
                  onPress={() => void p.generate()}
                  disabled={!p.canGenerate()}
                />
              </View>
            }
          >
            {(ticket) => (
              <>
                <Code matrix={ticket().matrix} />
                <View class="items-center" style={{ gap: 10 }}>
                  <Label mono size={13} lines={2}>
                    {ticket().endpoint}
                  </Label>
                  <Label ink="muted-foreground" size={12} lines={3}>
                    {tr('This code expires in 10 minutes. Only share it with your own device.')}
                  </Label>
                  <View class="flex-row items-center" style={{ gap: 7, flexWrap: 'wrap' }}>
                    <Action
                      icon="Maximize2"
                      label={tr('Enlarge QR code')}
                      testID="enlarge-qr"
                      onPress={() =>
                        app.open({
                          kind: 'mobile-qr',
                          deviceId: ticket().deviceId,
                          matrix: ticket().matrix,
                          endpoint: ticket().endpoint
                        })
                      }
                    />
                    <Action
                      icon="Copy"
                      label={tr('Copy pairing code')}
                      testID="copy-pairing"
                      onPress={() =>
                        app.run(
                          Clipboard.writeText(ticket().url).then(() => app.toast(tr('Copied')))
                        )
                      }
                    />
                    <Action
                      variant="ghost"
                      label={tr('Cancel pairing')}
                      testID="cancel-pairing"
                      onPress={() => p.revoke({ deviceId: ticket().deviceId, name: '' }, true)}
                    />
                  </View>
                </View>
              </>
            )}
          </If>
        </View>
      </Group>
      <Group title="Paired devices">
        <If when={p.rosterError()}>
          <View style={{ paddingVertical: 12 }}>
            <Label lines={4} ink="destructive">
              {p.rosterError()}
            </Label>
          </View>
        </If>
        <If when={!p.phones().length && !p.rosterError()}>
          <View style={{ paddingVertical: 14 }} testID="no-phones">
            <Label ink="muted-foreground">{tr('No devices paired yet.')}</Label>
          </View>
        </If>
        <Each of={p.phones()} key={(phone) => phone.deviceId}>
          {(phone, i) => (
            <Line
              first={i() === 0}
              label={phone().name || tr('Phone')}
              title="Phone"
              icon="Smartphone"
              description={`${tr('Paired')} ${new Date(phone().pairedAt).toLocaleDateString()}`}
              hint={
                <>
                  <If when={phone().keyFingerprint}>
                    {(fingerprint) => (
                      <Label size={11.5} mono ink="muted-foreground">
                        {fingerprint()}
                      </Label>
                    )}
                  </If>
                  <If when={phone().usesLegacyEncryption || phone().olderPairingMethod}>
                    <Label size={12} ink="muted-foreground" lines={3}>
                      {tr(
                        phone().usesLegacyEncryption
                          ? 'Uses older encryption. Update the Sunshine app on this device.'
                          : 'Uses an older pairing method. Update the Sunshine app on this phone.'
                      )}
                    </Label>
                  </If>
                </>
              }
            >
              <Action
                testID={`revoke-mobile-${i()}`}
                icon="Trash2"
                variant="ghost"
                label={tr('Revoke')}
                onPress={() => p.revoke(phone())}
              />
            </Line>
          )}
        </Each>
      </Group>
      <Sizing app={app} />
    </>
  )
}
