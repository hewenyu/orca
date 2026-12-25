/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, signal, cleanup } from 'nsh'
import { DEFAULT_FORMATTER_INCLUDE } from '../../../../src/shared/editor/formatting/editor-formatter'
import { Section } from './Section'
import { tr } from '../../i18n/language'
import { errorText } from '../../shell/catalog'
import { record } from '../../shell/records'
import { Action, Label, Tool } from '../../ui/controls'
import { Field } from '../../ui/dialog'
import { directories, readPresets, type SparsePreset } from '../../workspaces/presets'
import { Group, Line, Pick, LocalToggle } from '../controls'
import { EditValue } from '../EditValue'
import type { ProjectProps } from './state'

function Defaults(props: ProjectProps) {
  const { state: s } = props
  const { repo } = s
  const refs = signal<string[]>([])
  const primary = signal('')
  const controller = new AbortController()
  cleanup(() => controller.abort())
  async function load() {
    const [result, defaults] = await Promise.all([
      s.client.call(
        'repo.searchRefs',
        { ...s.selector, query: '', limit: 200 },
        15000,
        controller.signal
      ),
      s.client.call('repo.baseRefDefault', s.selector, 15000, controller.signal)
    ])
    if (record(result) && Array.isArray(result.refs)) {
      refs.set(
        result.refs.flatMap((ref) =>
          typeof ref === 'string' ? [ref.replace(/^refs\/(heads|remotes)\//, '')] : []
        )
      )
    }
    primary.set(
      record(defaults) && typeof defaults.defaultBaseRef === 'string' ? defaults.defaultBaseRef : ''
    )
  }
  void load().catch((error) => {
    if (!controller.signal.aborted) {
      s.app.fail(error)
    }
  })
  const base = () => repo().worktreeBaseRef
  return (
    <Section
      title="Worktree defaults"
      note="Default branch, directory, and visibility for new worktrees."
    >
      <Line
        first
        title="External worktrees"
        description={repo().externalWorktreeVisibility ? undefined : tr('Use global')}
      >
        <Pick
          id="project-external"
          choices={[
            { value: '', label: 'Use global' },
            { value: 'show', label: 'Show' },
            { value: 'hide', label: 'Hide' }
          ]}
          value={repo().externalWorktreeVisibility ?? ''}
          disabled={s.pending()}
          change={(value) => s.submit(s.changeRepo({ externalWorktreeVisibility: value || null }))}
        />
      </Line>
      <Line
        title="Default worktree base"
        description={
          base() ? '' : tr('Following primary branch ({{branch}})', { branch: primary() })
        }
      >
        <Pick
          literal
          id="project-base"
          value={base() ?? ''}
          disabled={s.pending()}
          change={(value) => s.submit(s.changeRepo({ worktreeBaseRef: value || null }))}
          choices={[
            { value: '', label: tr('Use Primary') },
            ...Array.from(new Set([base() ?? '', ...refs()]))
              .filter(Boolean)
              .map((value) => ({ value, label: value }))
          ]}
        />
      </Line>
      <Line
        title="Worktree location"
        stack
        description="Relative paths resolve from this project root."
      >
        <EditValue
          id="project-worktree-path"
          value={repo().worktreeBasePath ?? ''}
          save={(path) => s.changeRepo({ worktreeBasePath: path.trim() })}
        />
      </Line>
    </Section>
  )
}

function Sparse(props: ProjectProps) {
  const { state: s } = props
  const presets = signal<SparsePreset[]>([])
  const edit = signal<string>()
  const error = signal('')
  const name = signal('')
  const paths = signal('')
  const controller = new AbortController()
  cleanup(() => controller.abort())
  async function reload() {
    presets.set(await readPresets(s.client, s.summary.id, controller.signal))
  }
  void reload().catch((e) => {
    if (!controller.signal.aborted) {
      s.app.fail(e)
    }
  })
  function start(preset?: SparsePreset) {
    error.set('')
    name.set(preset?.name ?? '')
    paths.set(preset?.directories.join('\n') ?? '')
    edit.set(preset?.id ?? '')
  }
  async function save() {
    error.set('')
    try {
      const params = {
        ...s.selector,
        id: edit() || undefined,
        name: name().trim(),
        directories: directories(paths())
      }
      await s.write(() => s.client.call('repo.saveSparsePreset', params))
      edit.set(undefined)
      await reload()
    } catch (e) {
      error.set(errorText(e))
    }
  }
  function remove(row: SparsePreset) {
    s.confirm('Remove preset?', row.name, 'Remove', async () => {
      await s.write(() =>
        s.client.call('repo.removeSparsePreset', { ...s.selector, presetId: row.id })
      )
      if (edit() === row.id) {
        edit.set(undefined)
      }
      await reload()
    })
  }
  return (
    <Section
      title="Sparse checkout presets"
      note="Manage saved directory sets for sparse worktree creation."
      action={
        <Action
          testID="preset-add"
          onPress={() => start()}
          label={tr('New preset')}
          disabled={edit() !== undefined}
        />
      }
    >
      <Each of={presets()} key={(p) => p.id}>
        {(row, index) => (
          <Line title="" label={row().name} description={row().directories.join(' · ')}>
            <Action
              testID={`preset-edit-${index()}`}
              label={tr('Edit')}
              disabled={edit() !== undefined}
              onPress={() => start(row())}
            />
            <Tool
              testID={`preset-delete-${index()}`}
              name="Trash2"
              label={tr('Remove')}
              onPress={() => remove(row())}
            />
          </Line>
        )}
      </Each>
      <If
        when={edit() !== undefined}
        else={
          <If when={!presets().length}>
            <Line title="No sparse presets saved for this repository." />
          </If>
        }
      >
        <View style={{ gap: 10, paddingVertical: 14 }}>
          <Field label={tr('Name')} testID="preset-name" value={name} />
          <Field
            label={tr('Directories (one per line)')}
            multiline
            testID="preset-directories"
            value={paths}
          />
          <If when={error()}>
            <Label lines={4} ink="destructive">
              {error()}
            </Label>
          </If>
          <View class="flex-row" style={{ gap: 8 }}>
            <Action variant="ghost" label={tr('Cancel')} onPress={() => edit.set(undefined)} />
            <Action
              testID="preset-save"
              primary
              label={tr('Save')}
              disabled={s.pending() || !name().trim() || !paths().trim()}
              onPress={() => void save()}
            />
          </View>
        </View>
      </If>
    </Section>
  )
}

function SharedPaths(props: ProjectProps) {
  const { state: s } = props
  const adding = signal(false)
  const paths = () => s.repo().symlinkPaths ?? []
  async function add(text: string) {
    const symlinkPaths = [...new Set([...paths(), ...directories(text)])]
    await s.changeRepo({ symlinkPaths })
    adding.set(false)
  }
  return (
    <Section
      title="Worktree shared paths"
      note="Link paths from the primary checkout into new worktrees."
      action={
        <Action
          label={tr('Add path')}
          testID="share-add"
          onPress={() => adding.set(true)}
          disabled={adding()}
        />
      }
    >
      <Each of={paths()} key={(path) => path}>
        {(item, index) => (
          <Line title="" label={item()}>
            <Tool
              label={tr('Remove')}
              name="X"
              testID={`share-remove-${index()}`}
              onPress={() =>
                s.submit(s.changeRepo({ symlinkPaths: paths().filter((p) => p !== item()) }))
              }
            />
          </Line>
        )}
      </Each>
      <If
        when={adding()}
        else={
          <If when={!paths().length}>
            <Line title="No shared paths configured for this repository." />
          </If>
        }
      >
        <Line title="Relative path" stack>
          <EditValue id="share-path" value="" placeholder="node_modules" save={add} />
          <Action variant="ghost" label={tr('Cancel')} onPress={() => adding.set(false)} />
        </Line>
      </If>
    </Section>
  )
}

function Formatter(props: ProjectProps) {
  const { state: s } = props
  const command = signal(s.repo().editorFormatter?.command ?? '')
  const globs = signal(s.repo().editorFormatter?.include.join('\n') ?? DEFAULT_FORMATTER_INCLUDE)
  const failure = signal('')
  const stored = () => s.repo().editorFormatter
  const clean = () =>
    stored()?.command === command().trim() && stored()?.include.join('\n') === globs().trim()
  async function save() {
    failure.set('')
    const include = globs()
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (command().trim() && !include.length) {
      throw new Error(tr('Add a file pattern.'))
    }
    const formatter = { command: command().trim(), include }
    await s.changeRepo({ editorFormatter: formatter })
    if (
      stored()?.command !== formatter.command ||
      stored()?.include.join('\n') !== formatter.include.join('\n')
    ) {
      throw new Error(tr('Unable to save changes.'))
    }
    if (
      formatter.command === command().trim() &&
      globs()
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean)
        .join('\n') === include.join('\n')
    ) {
      command.set(formatter.command)
      globs.set(include.join('\n'))
    }
  }
  return (
    <Group title="Formatter command">
      <LocalToggle
        app={s.app}
        name="formatOnSave"
        title="Format on save"
        first
        description="Use this project’s formatter for Format on Save."
      />
      <Line
        title="Command"
        stack
        description="Run in the workspace root on the file’s host without a shell. Read stdin and print only formatted text to stdout."
      >
        <Field
          value={command}
          testID="formatter-command"
          placeholder="prettier --stdin-filepath ${file}"
        />
        <Field
          value={globs}
          testID="formatter-include"
          multiline
          label={tr('Include globs (one per line)')}
        />
        <If when={failure()}>
          <Label ink="destructive" lines={3}>
            {failure()}
          </Label>
        </If>
        <View class="flex-row items-center" style={{ gap: 7 }}>
          <Action
            testID="formatter-save"
            primary
            onPress={() => void save().catch((e) => failure.set(errorText(e)))}
            label={tr(clean() ? 'Formatter saved' : 'Save formatter')}
            disabled={s.pending() || clean()}
          />
          <Label ink="muted-foreground" grow lines={3} size={12}>
            {tr('Only matching paths are formatted.')}
          </Label>
        </View>
      </Line>
    </Group>
  )
}
export function Worktrees(props: ProjectProps) {
  return (
    <>
      <If when={props.state.repo().kind === 'git'}>
        <Defaults state={props.state} />
        <SharedPaths state={props.state} />
        <Sparse state={props.state} />
      </If>
      <Formatter state={props.state} />
    </>
  )
}
