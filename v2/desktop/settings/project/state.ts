import { cleanup, signal } from 'nsh'
import type {
  Project,
  ProjectConfig,
  ProjectHostSetup,
  ProjectMember,
  ProjectUpdateArgs
} from '../../../../src/shared/project/project-types'
import type { Repo } from '../../../../src/shared/repository/repo-types'
import { errorText, record, type Project as Summary } from '../../shell/catalog'
import type { Desktop } from '../../shell/desktop'
import { tr } from '../../i18n/language'

function isProject(value: unknown): value is Project {
  return (
    record(value) &&
    typeof value.id === 'string' &&
    Array.isArray(value.sourceRepoIds) &&
    (!value.members || Array.isArray(value.members)) &&
    (!value.config || record(value.config))
  )
}
function isSetup(value: unknown): value is ProjectHostSetup {
  return (
    record(value) &&
    typeof value.projectId === 'string' &&
    typeof value.id === 'string' &&
    typeof value.hostId === 'string' &&
    typeof value.path === 'string'
  )
}
function isRepo(row: unknown): row is Repo {
  return (
    record(row) &&
    typeof row.id === 'string' &&
    typeof row.displayName === 'string' &&
    typeof row.path === 'string' &&
    (row.kind === 'git' || row.kind === 'folder')
  )
}
export function memberFor(repo: Summary | Repo): ProjectMember {
  return {
    id: `member_${repo.id}`,
    displayName: repo.displayName,
    kind: repo.kind === 'folder' ? 'folder' : 'git',
    repoId: repo.id,
    sourcePath: repo.path,
    ...('gitRemoteIdentity' in repo && repo.gitRemoteIdentity
      ? { gitRemoteIdentity: repo.gitRemoteIdentity }
      : {})
  }
}

export function projectState(app: Desktop, summary: Summary) {
  const { client } = app
  const selector = { repo: `id:${summary.id}` }
  const current = signal<{ repo: Repo; project: Project; setups: ProjectHostSetup[] }>()
  const error = signal('')
  const pending = signal(false)
  let dead = false
  cleanup(() => {
    dead = true
  })
  const repo = () => current()!.repo
  const project = () => current()!.project
  const setups = () => current()!.setups
  const members = () =>
    project().members?.length ? (project().members ?? []) : [memberFor(repo())]
  const config = () => project().config ?? {}
  const id = () => ({ projectId: project().id })
  async function load() {
    const [raw, list, hosts] = await Promise.all([
      client.call('repo.show', selector),
      client.call('project.list', { deferInlineIcons: true }),
      client.call('projectHostSetup.list')
    ])
    if (
      !record(raw) ||
      !isRepo(raw.repo) ||
      raw.repo.id !== summary.id ||
      !record(list) ||
      !Array.isArray(list.projects) ||
      !record(hosts) ||
      !Array.isArray(hosts.setups)
    ) {
      throw new Error(tr('Could not load project settings.'))
    }
    const all: ProjectHostSetup[] = hosts.setups.filter(isSetup)
    const local = all.find((s) => s.repoId === summary.id && s.hostId === 'local')
    const items: Project[] = list.projects.filter(isProject)
    const found =
      items.find((p) => p.id === local?.projectId) ??
      items.find((p) => p.sourceRepoIds.includes(summary.id))
    if (!found) {
      throw new Error(tr('Project not found.'))
    }
    if (!dead) {
      current.set({
        repo: raw.repo,
        project: found,
        setups: all.filter((s) => s.projectId === found.id)
      })
    }
  }
  async function refresh() {
    if (pending()) {
      return
    }
    pending.set(true)
    error.set('')
    try {
      await load()
    } catch (e) {
      error.set(errorText(e))
    } finally {
      pending.set(false)
    }
  }
  async function write(action: () => Promise<unknown>) {
    if (pending()) {
      throw new Error(tr('Wait for the current settings change to finish.'))
    }
    pending.set(true)
    try {
      await action()
      await app.catalog.refresh()
      if (!dead) {
        await load()
      }
    } finally {
      pending.set(false)
    }
  }
  function changeRepo(updates: Record<string, unknown>) {
    return write(() => client.call('repo.update', { ...selector, updates }))
  }
  function changeProject(updates: ProjectUpdateArgs['updates']) {
    const expectedConfigUpdatedAt = project().configUpdatedAt ?? null
    return write(() => client.call('project.update', { ...id(), expectedConfigUpdatedAt, updates }))
  }
  function changeConfig(patch: Partial<ProjectConfig>) {
    return changeProject({ config: { ...config(), ...patch } })
  }
  function submit(action: Promise<unknown>) {
    app.run(action.then(() => app.toast(tr('Saved'))))
  }
  function confirm(title: string, description: string, action: string, run: () => Promise<void>) {
    app.open({ kind: 'confirm', title: tr(title), description, action: tr(action), run })
  }
  void refresh()
  return {
    app,
    summary,
    selector,
    client,
    current,
    repo,
    project,
    setups,
    config,
    id,
    members,
    refresh,
    write,
    changeConfig,
    changeRepo,
    changeProject,
    confirm,
    submit,
    pending,
    error
  }
}
export type ProjectState = ReturnType<typeof projectState>
export type ProjectProps = { state: ProjectState }
