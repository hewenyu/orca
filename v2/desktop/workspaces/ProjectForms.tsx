/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { tr } from '../i18n/language'
import { Scroll, View, signal } from 'nsh'
// oxlint-disable-next-line unicorn/prefer-node-protocol -- NSH exposes its native OS module by this name.
import { homedir } from 'os'
import type { Desktop, ShellProps } from '../shell/desktop'
import { errorText, record, records } from '../shell/catalog'
import { Action, Label, Row, Tool } from '../ui/controls'
import { Field, Footer, Frame, Popup, operation } from '../ui/dialog'

export function AddProject(props: ShellProps) {
  const { app } = props
  return (
    <Popup width={240} x={app.prefs.leftWidth() - 58} y={app.prefs.onboarding() ? 155 : 110}>
      <View style={{ padding: 6 }}>
        <View style={{ padding: 9, paddingVertical: 5 }}>
          <Label weight={600} size={11} ink="muted-foreground">
            {tr('Add project')}
          </Label>
        </View>
        <Row
          label={tr('Browse folder…')}
          testID="add-browse"
          icon="FolderOpen"
          shortcut="↵"
          active
          onPress={() => app.open({ kind: 'browse' })}
        />
        <Row
          label={tr('Clone from URL…')}
          testID="add-clone"
          icon="Globe"
          onPress={() => app.open({ kind: 'clone' })}
        />
        <Row
          label={tr('Create new project…')}
          testID="add-create"
          icon="Plus"
          onPress={() => app.open({ kind: 'create' })}
        />
      </View>
    </Popup>
  )
}
async function added(app: Desktop, result: unknown) {
  if (record(result) && typeof result.error === 'string' && result.error.trim()) {
    throw new Error(result.error)
  }
  if (!record(result) || !record(result.repo) || typeof result.repo.id !== 'string') {
    throw new Error(tr('Project was not returned by the host.'))
  }
  const id = result.repo.id
  app.prefs.collapsed.update((ids) => ids.filter((key) => key !== id))
  await app.catalog.refresh((w) => w.repoId === id)
  app.floating.set(false)
  app.show('workspaces')
  app.toast(tr('Added {{name}}', { name: String(result.repo.displayName ?? tr('project')) }))
}
export function BrowseProject(props: ShellProps) {
  const { app } = props
  const op = operation(app)
  const path = signal(homedir())
  const current = signal('')
  const folder = signal(false)
  const entries = signal<{ name: string; git: boolean }[]>([])
  const hidden = signal(false)
  let request = 0
  async function browse(value: string) {
    const version = ++request
    op.error.set('')
    try {
      const result = await app.client.call('files.browseServerDir', {
        path: value,
        markGitRepos: true
      })
      if (version !== request || !record(result) || typeof result.resolvedPath !== 'string') {
        return
      }
      path.set(result.resolvedPath)
      current.set(path())
      folder.set(result.isGitRepo !== true)
      entries.set(
        records(result.entries).flatMap((item) =>
          typeof item.name === 'string' && item.isDirectory
            ? [{ name: item.name, git: item.isGitRepo === true }]
            : []
        )
      )
    } catch (error) {
      if (version === request) {
        op.error.set(errorText(error))
      }
    }
  }
  void browse(path())
  function submit() {
    if (path() !== current()) {
      void browse(path())
      return
    }
    op.run(async () =>
      added(
        app,
        await app.client.call('repo.add', { path: path(), kind: folder() ? 'folder' : 'git' })
      )
    )
  }
  return (
    <Frame app={app} title={tr('Open project')} error={op.error()}>
      <View class="flex-row items-center gap-2">
        <Tool
          label={tr('Parent folder')}
          name="ArrowUp"
          disabled={current() === '/'}
          onPress={() => void browse(current().split('/').slice(0, -1).join('/') || '/')}
        />
        <View class="flex-1">
          <Field testID="folder-path" value={path} submit={() => void browse(path())} />
        </View>
        <Tool label={tr('Home')} name="House" onPress={() => void browse(homedir())} />
        <Tool
          label={tr('Show hidden folders')}
          name={hidden() ? 'Eye' : 'EyeOff'}
          active={hidden()}
          onPress={() => hidden.update((v) => !v)}
        />
      </View>
      <Scroll style={{ height: 280, flexShrink: 1 }}>
        <Each
          of={entries().filter((item) => hidden() || !item.name.startsWith('.'))}
          key={(item) => item.name}
        >
          {(entry) => (
            <Row
              icon={entry().git ? 'FolderGit2' : 'Folder'}
              testID={`browse-${entry().name}`}
              label={entry().name}
              shortcut={entry().git ? 'Git' : '›'}
              onPress={() => void browse(`${current().replace(/\/$/, '')}/${entry().name}`)}
            />
          )}
        </Each>
      </Scroll>
      <Footer
        app={app}
        label={path() === current() ? tr('Open') : tr('Go')}
        submit={submit}
        disabled={!path().trim()}
      >
        <If
          when={folder() && path() === current()}
          else={
            <Label ink="muted-foreground" size={12}>
              {folder() ? tr('Folder') : tr('Git repository')}
            </Label>
          }
        >
          <Action
            testID="group-folder"
            label={tr('Group repositories…')}
            onPress={() => app.open({ kind: 'group', path: current() })}
          />
        </If>
      </Footer>
    </Frame>
  )
}

export function CreateProject(props: ShellProps & { clone: boolean }) {
  const { app } = props
  const clone = props.clone
  const op = operation(app)
  const parent = signal('')
  const name = signal('')
  const url = signal('')
  const git = signal(true)
  app.run(
    app.client.call('repo.defaultCreateParent').then((result) => {
      if (record(result) && typeof result.parentPath === 'string' && !parent()) {
        parent.set(result.parentPath)
      }
    })
  )
  const disabled = () => !parent().trim() || !(clone ? url() : name()).trim()
  function submit() {
    if (disabled()) {
      return
    }
    op.run(async () => {
      const key = name().trim()
      if (key === '.' || key === '..' || /[\\/]/.test(key)) {
        throw new Error(tr('Enter a folder name without path separators.'))
      }
      const result = clone
        ? await app.client.call(
            'repo.clone',
            { url: url().trim(), destination: parent().trim(), folderName: key || undefined },
            300000
          )
        : await app.client.call(
            'repo.create',
            { name: key, parentPath: parent().trim(), kind: git() ? 'git' : 'folder' },
            120000
          )
      await added(app, result)
    })
  }
  return (
    <Frame
      app={app}
      title={clone ? tr('Clone from URL') : tr('Create new project')}
      error={op.error()}
    >
      <If
        when={clone}
        else={
          <View class="flex-row gap-2">
            <Action label={tr('Git repository')} primary={git()} onPress={() => git.set(true)} />
            <Action
              label={tr('Folder')}
              testID="folder-kind"
              primary={!git()}
              onPress={() => git.set(false)}
            />
          </View>
        }
      >
        <Field
          label={tr('Repository URL')}
          placeholder="https://…"
          value={url}
          testID="clone-url"
          autoFocus
        />
      </If>
      <Field
        label={clone ? tr('Folder name (optional)') : tr('Project name')}
        value={name}
        placeholder={tr('Name')}
        testID="project-name"
        submit={submit}
        autoFocus={!clone}
      />
      <Field
        label={tr('Parent directory')}
        value={parent}
        testID="project-parent"
        submit={submit}
      />
      <Footer
        app={app}
        label={clone ? tr('Clone') : tr('Create')}
        submit={submit}
        disabled={disabled()}
      />
    </Frame>
  )
}
