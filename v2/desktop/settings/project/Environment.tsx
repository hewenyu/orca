/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Picker, signal, View, cleanup } from 'nsh'
import {
  parseDotenvBlock,
  PROJECT_ENV_NAME_RE
} from '../../../../src/shared/project/config/parse-dotenv-block'
import { isAllowedProjectSecretEnvName } from '../../../../src/shared/project/config/project-runtime-secret-env'
import { Section, Empty } from './Section'
import { tr } from '../../i18n/language'
import { Action, Tool } from '../../ui/controls'
import { Field } from '../../ui/dialog'
import { Line, Toggle } from '../controls'
import { EditValue } from '../EditValue'
import type { ProjectProps } from './state'

export function allowed(name: string) {
  return (
    PROJECT_ENV_NAME_RE.test(name) && name !== '__PROTO__' && isAllowedProjectSecretEnvName(name)
  )
}
const maxSize = 128 * 1024
type Props = ProjectProps & { reserved: (name: string) => boolean; ready: boolean }
export function Environment(props: Props) {
  const { state: s } = props
  const name = signal('')
  const value = signal('')
  const adding = signal(false)
  const choices = signal<string[]>([])
  const selected = signal(new Set<string>())
  const source = signal('')
  const importing = signal(false)
  let dead = false
  let pending = new Map<string, string>()
  const variables = () => s.config().envVars ?? {}
  const names = () => Object.keys(variables()).sort()
  const disabled = () => s.pending() || !props.ready
  const available = (key: string) => allowed(key) && !props.reserved(key) && !names().includes(key)
  function clear() {
    pending.clear()
    selected.set(new Set())
    name.set('')
    value.set('')
    source.set('')
    choices.set([])
    adding.set(false)
    importing.set(false)
  }
  cleanup(() => {
    dead = true
    clear()
  })
  async function save(key: string, text: string) {
    if (!allowed(key) || props.reserved(key) || text.includes('\0')) {
      throw new Error(tr('Invalid or reserved variable.'))
    }
    await s.changeConfig({ envVars: { ...variables(), [key]: text } })
  }
  async function add() {
    const key = name().trim()
    if (!available(key)) {
      throw new Error(
        tr('Choose a unique, non-reserved name using uppercase letters, digits and underscores.')
      )
    }
    await save(key, value())
    clear()
  }
  function remove(key: string) {
    s.confirm('Remove variable?', key, 'Remove', async () => {
      const envVars = { ...variables() }
      delete envVars[key]
      await s.changeConfig({ envVars })
    })
  }
  function preview(text: string) {
    if (text.length > maxSize || text.includes('\0')) {
      throw new Error(tr('Choose a text file up to 128 KB.'))
    }
    const items = parseDotenvBlock(text).entries.filter(([key]) => available(key))
    if (!items.length || items.length > 200) {
      throw new Error(tr('Choose 1–200 new variables. Invalid and existing names are skipped.'))
    }
    clear()
    pending = new Map(items)
    choices.set([...pending.keys()])
    importing.set(true)
  }
  async function pick() {
    const item = (await Picker.pickFiles({ multiple: false, limit: 1, maxSize }))[0]
    if (!item || dead) {
      return
    }
    if (!item.file || item.file.size > maxSize) {
      throw new Error(tr('Choose a text file up to 128 KB.'))
    }
    const text = await item.file.text()
    if (!dead) {
      preview(text)
    }
  }
  function choose(key: string, on: boolean) {
    const next = new Set(selected())
    if (on) {
      next.add(key)
    } else {
      next.delete(key)
    }
    selected.set(next)
  }
  async function apply() {
    const envVars = { ...variables() }
    for (const key of selected()) {
      if (!available(key) || !pending.has(key)) {
        throw new Error(tr('Review the current list of variables.'))
      }
      envVars[key] = pending.get(key)!
    }
    await s.changeConfig({ envVars })
    clear()
  }
  return (
    <Section
      action={
        <Action
          label={tr('Import .env')}
          testID="env-import"
          disabled={disabled() || adding() || importing()}
          onPress={() => importing.set(true)}
        />
      }
      title="Environment variables"
      icon="Code"
      note="Non-secret values for terminals, agents, and hooks."
    >
      <If when={!names().length}>
        <Empty title="No variables yet" />
      </If>
      <Each of={names()} key={(key) => key}>
        {(key, index) => (
          <Line first={index() === 0} title="" label={key()} stack>
            <View class="flex-row items-center" style={{ gap: 5 }}>
              <View style={{ flex: 1 }}>
                <EditValue
                  id={`env-${key()}`}
                  value={variables()[key()] ?? ''}
                  disabled={disabled()}
                  save={(text) => save(key(), text)}
                />
              </View>
              <Tool
                testID={`delete-env-${key()}`}
                name="Trash2"
                label={tr('Remove variable')}
                disabled={disabled()}
                onPress={() => remove(key())}
              />
            </View>
          </Line>
        )}
      </Each>
      <If when={adding()}>
        <Line title="Add variable" stack>
          <Field value={name} testID="env-name" label={tr('Name')} placeholder="APP_MODE" />
          <Field value={value} testID="env-value" label={tr('Value')} />
          <View class="flex-row" style={{ gap: 7 }}>
            <Action variant="ghost" label={tr('Cancel')} onPress={clear} disabled={s.pending()} />
            <Action
              label={tr('Save')}
              testID="env-submit"
              primary
              disabled={!name().trim() || disabled()}
              onPress={() => s.submit(add())}
            />
          </View>
        </Line>
      </If>
      <If when={importing()}>
        <Line
          title="Import .env"
          stack
          description="Only select non-secret values. They are stored in plain text in the project configuration."
        >
          <If when={!choices().length}>
            <Field
              value={source}
              testID="env-input"
              multiline
              secret
              placeholder="APP_MODE=development"
            />
          </If>
          <Each of={choices()} key={(v) => v}>
            {(key) => (
              <Toggle
                id={`include-${key()}`}
                title=""
                label={key()}
                checked={selected().has(key())}
                disabled={disabled()}
                onChange={(on) => choose(key(), on)}
              />
            )}
          </Each>
          <View class="flex-row" style={{ gap: 7, flexWrap: 'wrap' }}>
            <Action
              variant="ghost"
              label={tr('Cancel')}
              disabled={s.pending()}
              testID="env-cancel"
              onPress={clear}
            />
            <If when={!choices().length}>
              <Action
                label={tr('Choose file…')}
                onPress={() => s.app.run(pick())}
                disabled={disabled()}
              />
              <Action
                label={tr('Preview')}
                testID="env-preview"
                primary
                disabled={!source() || disabled()}
                onPress={() => {
                  try {
                    preview(source())
                  } catch (e) {
                    s.app.fail(e)
                  }
                }}
              />
            </If>
            <If when={choices().length}>
              <Action
                label={tr('Import')}
                testID="env-apply"
                primary
                disabled={!selected().size || disabled()}
                onPress={() => s.submit(apply())}
              />
            </If>
          </View>
        </Line>
      </If>
      <If when={!adding() && !importing()}>
        <View
          class="flex-row justify-center"
          style={{ gap: 7, paddingVertical: 10, flexWrap: 'wrap' }}
        >
          <Action
            label={tr('Add variable')}
            testID="env-add"
            disabled={disabled()}
            onPress={() => adding.set(true)}
          />
        </View>
      </If>
    </Section>
  )
}
