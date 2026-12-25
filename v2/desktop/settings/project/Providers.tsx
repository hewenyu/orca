/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { signal, View } from 'nsh'
import { Section } from './Section'
import { tr } from '../../i18n/language'
import { Action } from '../../ui/controls'
import { Field } from '../../ui/dialog'
import { Line } from '../controls'
import type { ProjectProps } from './state'
type Provider = 'onepassword' | 'awsSecretsManager'
function ProviderRow(props: ProjectProps & { provider: Provider; refresh: () => Promise<void> }) {
  const { state: s, provider } = props
  const aws = provider === 'awsSecretsManager'
  const current = () => s.config().secretConnectors
  const active = () => current()?.[provider]?.enabled === true
  const editing = signal(false)
  const scope = signal('')
  const account = signal('')
  const host = signal('')
  function edit() {
    const config = current()
    scope.set((aws ? config?.awsSecretsManager?.region : config?.onepassword?.vault) ?? '')
    account.set(
      (aws ? config?.awsSecretsManager?.localProfile : config?.onepassword?.account) ?? ''
    )
    host.set((aws ? config?.awsSecretsManager?.roleArn : config?.onepassword?.connectHost) ?? '')
    editing.set(true)
  }
  async function save(enabled: boolean) {
    const first = scope().trim()
    const second = account().trim() || undefined
    const third = host().trim() || undefined
    const connectors = { ...current() }
    if (aws) {
      if (!first) {
        throw new Error(tr('Enter an AWS region.'))
      }
      connectors.awsSecretsManager = {
        enabled,
        region: first,
        localProfile: second,
        roleArn: third
      }
    } else {
      if (third && !/^https?:\/\/[^\s@]+$/i.test(third)) {
        throw new Error(tr('Enter a valid host URL.'))
      }
      connectors.onepassword = {
        enabled,
        vault: first || undefined,
        account: second,
        connectHost: third
      }
    }
    await s.changeConfig({ secretConnectors: connectors })
    editing.set(false)
    await props.refresh()
  }
  function disconnect() {
    edit()
    s.confirm(
      'Disconnect provider?',
      tr('New terminals and agents may be missing required secrets.'),
      'Disconnect',
      () => save(false)
    )
  }
  return (
    <>
      <Line
        first={aws}
        title={aws ? 'AWS Secrets Manager' : '1Password'}
        description={active() ? 'Configured' : 'Not set up'}
      >
        <Action
          testID={`setup-${provider}`}
          disabled={s.pending()}
          label={tr(active() ? 'Edit' : 'Set up')}
          onPress={edit}
        />
      </Line>
      <If when={editing()}>
        <View style={{ gap: 10, paddingVertical: 10 }}>
          <Field value={scope} label={tr(aws ? 'Region' : 'Vault')} testID="provider-scope" />
          <Field
            value={account}
            label={tr(aws ? 'Local profile' : 'Account')}
            testID="provider-account"
          />
          <Field
            value={host}
            label={tr(aws ? 'Role ARN' : 'Connect host')}
            testID="provider-host"
          />
          <View class="flex-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <If when={active()}>
              <Action
                danger
                disabled={s.pending()}
                label={tr('Disconnect')}
                testID="provider-disconnect"
                onPress={disconnect}
              />
            </If>
            <Action
              variant="ghost"
              label={tr('Cancel')}
              onPress={() => editing.set(false)}
              disabled={s.pending()}
            />
            <Action
              primary
              label={tr('Save')}
              testID="provider-save"
              disabled={s.pending() || (aws && !scope().trim())}
              onPress={() => s.submit(save(true))}
            />
          </View>
        </View>
      </If>
    </>
  )
}
export function Providers(props: ProjectProps & { refresh: () => Promise<void> }) {
  return (
    <Section
      title="Secret providers"
      icon="ShieldCheck"
      note="Fetch secrets from a manager instead of saving values in Sunshine."
    >
      <ProviderRow state={props.state} provider="awsSecretsManager" refresh={props.refresh} />
      <ProviderRow state={props.state} provider="onepassword" refresh={props.refresh} />
    </Section>
  )
}
