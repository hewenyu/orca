/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { signal, View } from 'nsh'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { ProjectMember } from '../../../../src/shared/project/project-types'
import { Section } from './Section'
import { tr } from '../../i18n/language'
import { record, records } from '../../shell/records'
import { Action, Label, Tool } from '../../ui/controls'
import { Line } from '../controls'
import { EditValue } from '../EditValue'
import { memberFor, type ProjectProps } from './state'

export function Members(props: ProjectProps) {
  const { state: s } = props
  const fromDisk = signal(false)
  const source = (m: ProjectMember) =>
    m.sourcePath || s.app.catalog.settingsProjects().find((r) => r.id === m.repoId)?.path
  const linked = (path: string) => s.members().some((m) => source(m) === path)
  const entry = (path: string, kind: 'folder' | 'git'): ProjectMember => {
    const repo = s.app.catalog.settingsProjects().find((r) => r.path === path)
    if (repo) {
      return memberFor(repo)
    }
    const displayName = path.split(/[\\/]/).findLast(Boolean)
    if (!displayName) {
      throw new Error(tr('Choose a folder.'))
    }
    return {
      id: `member_${crypto.randomUUID()}`,
      displayName,
      kind,
      sourcePath: path,
      sourceHostId: 'local'
    }
  }
  async function append(rows: ProjectMember[]) {
    if (!rows.length) {
      throw new Error(tr('No new repositories found in folder'))
    }
    for (const row of rows) {
      const path = source(row)
      if (!path || linked(path)) {
        throw new Error(tr('This folder is already part of the project.'))
      }
    }
    await s.changeProject({ members: [...s.members(), ...rows] })
    fromDisk.set(false)
  }
  async function disk(path: string) {
    const result = await s.client.call('files.browseServerDir', {
      path: path.trim(),
      markGitRepos: true
    })
    if (!record(result) || typeof result.resolvedPath !== 'string') {
      throw new Error(tr('Choose a folder.'))
    }
    await append([entry(result.resolvedPath, result.isGitRepo ? 'git' : 'folder')])
  }
  async function scan(path: string) {
    const result = await s.client.call('projectGroup.scanNested', { path }, 30000)
    if (!record(result) || !Array.isArray(result.repos)) {
      throw new Error(tr('Could not check nested repositories.'))
    }
    const paths = records(result.repos).flatMap((row) =>
      typeof row.path === 'string' && !linked(row.path) ? [row.path] : []
    )
    if (!paths.length) {
      return s.app.toast(tr('No new repositories found in folder'))
    }
    s.confirm('Add repositories?', paths.join('\n'), 'Add', () =>
      append(paths.map((p) => entry(p, 'git')))
    )
  }
  function add() {
    const items: MenuItem[] = [
      {
        label: tr('Add repository or folder from disk…'),
        onSelect: () => fromDisk.set(true)
      }
    ]
    for (const repo of s.app.catalog.settingsProjects()) {
      if (!linked(repo.path)) {
        items.push({ label: repo.displayName, onSelect: () => s.submit(append([memberFor(repo)])) })
      }
    }
    s.app.run(Menu.popup(items))
  }
  function remove(row: ProjectMember) {
    s.confirm(
      'Remove member?',
      tr('Remove {{name}} from this project? Files stay on disk.', { name: row.displayName }),
      'Remove',
      () => s.changeProject({ members: s.members().filter((m) => m.id !== row.id) })
    )
  }
  function update(id: string, field: 'defaultRemote' | 'defaultBaseBranch', value: string) {
    const choice = value.trim()
    if (choice && (/^[-/]|\.\.|[\s~^:?*[\\]|@\{|\/$/.test(choice) || choice.length > 512)) {
      throw new Error(tr('Enter a valid Git name.'))
    }
    return s.changeProject({
      members: s
        .members()
        .map((row) => (row.id === id ? { ...row, [field]: choice || undefined } : row))
    })
  }
  return (
    <Section
      title="Repositories & folders"
      note="New workspaces include these members. Changes in linked folders are shared."
      action={
        <Action
          label={tr('Add')}
          onPress={add}
          testID="member-add"
          disabled={s.pending() || s.members().length >= 128}
        />
      }
    >
      <If when={fromDisk()}>
        <Line title="Folder path" stack>
          <EditValue id="member-path" placeholder={tr('Absolute path')} value="" save={disk} />
          <Action variant="ghost" label={tr('Cancel')} onPress={() => fromDisk.set(false)} />
        </Line>
      </If>
      <Each of={s.members()} key={(m) => m.id}>
        {(row, index) => (
          <>
            <Line
              title=""
              first={index() === 0}
              label={row().displayName}
              icon={row().kind === 'folder' ? 'Folder' : 'FolderGit2'}
            >
              <Label ink="muted-foreground">{row().kind === 'git' ? 'Git' : tr('Folder')}</Label>
              <If
                when={row().repoId === s.repo().id}
                else={
                  <Tool
                    name="Trash2"
                    label={tr('Remove')}
                    testID={`member-remove-${index()}`}
                    onPress={() => remove(row())}
                  />
                }
              >
                <Label ink="muted-foreground">{tr('Initial')}</Label>
              </If>
              <If when={source(row())}>
                {(path) => (
                  <Tool
                    name="ExternalLink"
                    label={tr('Open in file manager')}
                    onPress={() =>
                      s.app.run(s.client.call('shell.openInFileManager', { path: path() }))
                    }
                  />
                )}
              </If>
            </Line>
            <View style={{ gap: 7, paddingBottom: 17 }}>
              <Label ink="muted-foreground" lines={3}>
                {source(row()) || row().gitRemoteIdentity?.canonicalKey || tr('Not configured')}
              </Label>
              <If when={row().kind === 'git'}>
                <View class="flex-row items-center" style={{ gap: 9, flexWrap: 'wrap' }}>
                  <Label size={12} ink="muted-foreground">
                    {tr('Remote')}
                  </Label>
                  <View style={{ flex: 1, minWidth: 116 }}>
                    <EditValue
                      id={`member-remote-${index()}`}
                      value={row().defaultRemote ?? ''}
                      placeholder="origin"
                      save={(value) => update(row().id, 'defaultRemote', value)}
                    />
                  </View>
                  <Label size={12} ink="muted-foreground">
                    {tr('Base branch')}
                  </Label>
                  <View style={{ flex: 1, minWidth: 116 }}>
                    <EditValue
                      id={`member-branch-${index()}`}
                      value={row().defaultBaseBranch ?? ''}
                      placeholder={tr('Default branch')}
                      save={(value) => update(row().id, 'defaultBaseBranch', value)}
                    />
                  </View>
                </View>
              </If>
              <If when={row().kind === 'folder' ? source(row()) : undefined}>
                {(path) => (
                  <Action
                    label={tr('Refresh repositories from folder')}
                    onPress={() => s.app.run(scan(path()))}
                  />
                )}
              </If>
            </View>
          </>
        )}
      </Each>
    </Section>
  )
}
