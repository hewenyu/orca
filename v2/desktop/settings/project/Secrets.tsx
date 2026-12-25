/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { signal, View, cleanup } from 'nsh'
import type { ProjectSecretStage } from '../../../../src/shared/project/project-config-types'
import { Section, Empty } from './Section'
import { tr } from '../../i18n/language'
import { Action, Tool, Label } from '../../ui/controls'
import { Field } from '../../ui/dialog'
import { Line, Pick, Toggle } from '../controls'
import { PROJECT_ENV_NAME_RE } from '../../../../src/shared/project/config/parse-dotenv-block'
import { Environment, allowed } from './Environment'
import { Providers } from './Providers'
import { secrets, type SecretState } from './bindings'
import type { ProjectProps } from './state'

function Edit(props: ProjectProps & { store: SecretState; name: string; close: () => void }) {
  const { state: s, store } = props
  const current = store.declared(props.name)
  const name = signal(props.name)
  const stage = signal<ProjectSecretStage>(current?.stage ?? 'runtime')
  const required = signal(current?.required !== false)
  const gap = () => !store.status()?.vaultAvailable
  const kind = signal(store.match(props.name)?.kind ?? (gap() ? 'host-env' : 'host-vault'))
  const input = signal('')
  const key = signal('')
  const saving = signal(false)
  const locked = () => saving() || store.disabled()
  const shared = store.fromFile(props.name)
  const choices = () => [
    { value: 'host-vault', label: 'Local vault', disabled: gap() },
    { value: 'host-env', label: 'Host environment variable' },
    {
      value: 'aws-secrets-manager',
      label: 'AWS Secrets Manager',
      disabled: !s.config().secretConnectors?.awsSecretsManager?.enabled
    },
    {
      value: 'onepassword',
      label: '1Password',
      disabled: !s.config().secretConnectors?.onepassword?.enabled
    }
  ]
  const label = () =>
    kind() === 'host-vault'
      ? 'Secret value'
      : kind() === 'host-env'
        ? 'Environment variable'
        : kind() === 'onepassword'
          ? '1Password reference'
          : 'Secret ID'
  function discard() {
    input.set('')
    key.set('')
  }
  cleanup(discard)
  function binding(): Record<string, string> | undefined {
    const value = input()
    if (!value) {
      return
    }
    if (choices().find((v) => v.value === kind())?.disabled) {
      throw new Error(tr('Choose an available provider.'))
    }
    switch (kind()) {
      case 'host-env':
        if (!PROJECT_ENV_NAME_RE.test(value.trim())) {
          throw new Error(tr('Invalid environment variable name.'))
        }
        return { kind: kind(), envVarName: value.trim() }
      case 'onepassword':
        if (!value.trim().startsWith('op://')) {
          throw new Error(tr('Enter an op:// reference.'))
        }
        return { kind: kind(), reference: value.trim() }
      case 'aws-secrets-manager':
        return {
          kind: kind(),
          secretId: value.trim(),
          ...(key().trim() ? { jsonKey: key().trim() } : {})
        }
      case 'host-vault':
        return { kind: kind(), literalValue: value }
      default:
        throw new Error(tr('Choose an available provider.'))
    }
  }
  async function save() {
    if (locked()) {
      return
    }
    const id = name().trim()
    if (
      !allowed(id) ||
      (!props.name && store.reserved(id)) ||
      Object.hasOwn(s.config().envVars ?? {}, id)
    ) {
      throw new Error(
        tr('Choose a unique, non-reserved name using uppercase letters, digits and underscores.')
      )
    }
    const value = binding()
    saving.set(true)
    try {
      if (
        !shared &&
        (!current ||
          stage() !== (current.stage ?? 'runtime') ||
          required() !== (current.required !== false))
      ) {
        await store.change({ ...current, name: id, required: required(), stage: stage() })
      }
      if (value) {
        await store.bind(id, value)
      }
      discard()
      props.close()
    } catch (e) {
      if (store.declared(id) && !current) {
        props.close()
      }
      throw e
    } finally {
      saving.set(false)
    }
  }
  return (
    <View style={{ gap: 9, paddingVertical: 10 }}>
      <If when={!props.name}>
        <Field testID="secret-name" label={tr('Name')} value={name} placeholder="API_KEY" />
      </If>
      <If when={!shared}>
        <Toggle
          id="secret-required"
          first
          title="Required"
          checked={required()}
          onChange={(v) => required.set(v)}
          disabled={locked()}
        />
        <Line title="Stage">
          <Pick
            id="secret-stage"
            value={stage()}
            choices={[
              { value: 'runtime', label: 'Runtime' },
              { value: 'build', label: 'Build' },
              { value: 'both', label: 'Both' }
            ]}
            change={(v) => {
              if (v === 'runtime' || v === 'build' || v === 'both') {
                stage.set(v)
              }
            }}
            disabled={locked()}
          />
        </Line>
      </If>
      <Line title="Source">
        <Pick
          value={kind()}
          choices={choices()}
          id="secret-kind"
          disabled={locked()}
          change={(v) => {
            discard()
            kind.set(v)
          }}
        />
      </Line>
      <If when={kind() === 'host-vault'}>
        <Field testID="secret-value" label={tr('Secret value')} secret value={input} />
      </If>
      <If when={kind() !== 'host-vault'}>
        <Field testID="secret-reference" label={tr(label())} value={input} />
      </If>
      <If when={kind() === 'aws-secrets-manager'}>
        <Field testID="secret-json-key" value={key} label={tr('JSON key (optional)')} />
      </If>
      <Label ink="muted-foreground" lines={3}>
        {tr('Leave blank to keep the current binding or declare a name only.')}
      </Label>
      <View class="flex-row" style={{ gap: 7, flexWrap: 'wrap' }}>
        <If when={store.match(props.name)}>
          <Action
            testID="secret-unbind"
            danger
            label={tr('Unbind')}
            disabled={locked()}
            onPress={() => {
              props.close()
              store.remove(props.name, true)
            }}
          />
        </If>
        <Action
          testID="secret-cancel"
          variant="ghost"
          label={tr('Cancel')}
          disabled={locked()}
          onPress={() => {
            discard()
            props.close()
          }}
        />
        <Action
          testID="secret-save"
          label={tr('Save')}
          primary
          disabled={locked() || !name().trim() || (shared && !input())}
          onPress={() => s.submit(save())}
        />
      </View>
    </View>
  )
}

export function Secrets(props: ProjectProps) {
  const { state: s } = props
  const store = secrets(s)
  const editing = signal<string>()
  const blocked = () => store.disabled() || editing() !== undefined
  const close = () => editing.set(undefined)
  return (
    <>
      <Environment state={s} ready={store.ready()} reserved={store.reserved} />
      <Section
        title="Secrets"
        icon="Key"
        note="Resolved on each host when a terminal or agent starts."
      >
        <If when={store.failed()}>
          <Line first title="Could not load secret bindings.">
            <Action label={tr('Retry')} onPress={() => void store.load()} />
          </Line>
        </If>
        <If when={store.ready() && !store.rows().length}>
          <Empty title="No secrets yet" />
        </If>
        <Each of={store.rows()} key={(v) => v}>
          {(name, index) => (
            <>
              <Line
                first={index() === 0}
                title=""
                label={name()}
                description={store.summary(name())}
              >
                <Action
                  testID={`edit-secret-${name()}`}
                  label={tr('Edit')}
                  disabled={blocked()}
                  onPress={() => editing.set(name())}
                />
                <If when={!store.fromFile(name())}>
                  <Tool
                    testID={`delete-secret-${name()}`}
                    name="Trash2"
                    label={tr('Remove secret')}
                    disabled={blocked()}
                    onPress={() => store.remove(name(), false)}
                  />
                </If>
              </Line>
              <If when={editing() === name()}>
                <Edit state={s} store={store} name={name()} close={close} />
              </If>
            </>
          )}
        </Each>
        <If
          when={
            (!store.status()?.vaultAvailable || !!store.status()?.protectionGap) &&
            editing() !== undefined
          }
        >
          <Label ink="muted-foreground" size={12} lines={4}>
            {store.status()?.vaultAvailable
              ? store.status()?.protectionGap
              : tr(
                  'Encrypted storage is unavailable. Use an external provider or a host environment variable.'
                )}
          </Label>
        </If>
        <If when={editing() === ''}>
          <Edit state={s} store={store} name="" close={close} />
        </If>
        <If when={editing() === undefined}>
          <View class="flex-row justify-center" style={{ gap: 8, paddingVertical: 10 }}>
            <Action
              label={tr('Add secret')}
              testID="secret-add"
              onPress={() => editing.set('')}
              disabled={blocked()}
            />
            <If when={store.rows().length}>
              <Action
                label={tr(store.busy() ? 'Checking…' : 'Check secrets')}
                testID="secret-check"
                onPress={() => void store.load(true)}
                disabled={blocked()}
              />
            </If>
          </View>
        </If>
      </Section>
      <Providers state={s} refresh={store.load} />
    </>
  )
}
