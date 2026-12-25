/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, token } from 'nsh'
import { tr } from '../../i18n/language'
import { Action, Icon, Label, Tool } from '../../ui/controls'
import { Group, Line, LinkRow, Title } from '../controls'
import { Orchestration } from '../team/Orchestration'
import type { ProjectPage } from '../routes'
import type { ShellProps } from '../../shell/desktop'
import type { Project } from '../../shell/catalog'
import { projectState, type ProjectProps } from './state'
import { pages } from './pages'
import { General } from './General'
import { Members } from './Members'
import { Secrets } from './Secrets'
import { Hooks } from './Hooks'
import { Worktrees } from './Worktrees'
import { Hosts, AgentTrust } from './Hosts'
import { Source } from './Source'

function Detail(props: ProjectProps & { page: ProjectPage }) {
  const { state } = props
  switch (props.page) {
    case 'general':
      return <General state={state} />
    case 'orchestration':
      return <Orchestration app={state.app} project={state.summary} />
    case 'members':
      return <Members state={state} />
    case 'secrets':
      return <Secrets state={state} />
    case 'hooks':
      return <Hooks state={state} />
    case 'worktrees':
      return <Worktrees state={state} />
    case 'hosts':
      return <Hosts state={state} />
    case 'agents':
      return <AgentTrust state={state} />
    case 'source':
      return <Source state={state} />
  }
}
function PageLink(props: ProjectProps & { page: ProjectPage; first?: boolean; summary?: string }) {
  const { state, page } = props
  const item = pages[page]
  return (
    <LinkRow
      title={item.title}
      icon={item.icon}
      description={item.description}
      first={props.first}
      id={`project-${page}`}
      summary={props.summary}
      onPress={() => state.app.route.project(state.summary.id, page)}
    />
  )
}
function Overview(props: ProjectProps) {
  const { state } = props
  const { app } = state
  const variables = () => {
    const rows = Object.keys(state.config().envVars ?? {}).length
    const secrets = state.config().secretDeclarations?.length ?? 0
    return (
      [
        rows ? tr('{{count}} env', { count: rows }) : '',
        secrets ? tr('{{count}} secrets', { count: secrets }) : ''
      ]
        .filter(Boolean)
        .join(' · ') || tr('None')
    )
  }
  const git = () => state.repo().kind === 'git'
  function remove() {
    state.confirm(
      'Remove project?',
      tr('Remove {{name}} and its workspaces from Sunshine? The project folder stays on disk.', {
        name: state.repo().displayName
      }),
      'Remove',
      async () => {
        await state.client.call('repo.rm', state.selector)
        app.route.project('')
        await app.catalog.refresh()
      }
    )
  }
  return (
    <>
      <Group>
        <PageLink state={state} page="general" first />
        <PageLink state={state} page="orchestration" />
      </Group>
      <View style={{ gap: 15 }}>
        <View style={{ gap: 3 }}>
          <Label size={15} weight={600}>
            {tr('Project context')}
          </Label>
          <Label size={13} ink="muted-foreground" lines={3}>
            {tr('Code, secrets, and setup hooks provided to workspaces and sandboxes.')}
          </Label>
        </View>
        <Group>
          <PageLink
            state={state}
            page="members"
            first
            summary={tr('{{count}} members', { count: state.members().length })}
          />
          <PageLink state={state} page="secrets" summary={variables()} />
          <PageLink state={state} page="hooks" />
        </Group>
      </View>
      <View style={{ gap: 15 }}>
        <View style={{ gap: 3 }}>
          <Label size={15} weight={600}>
            {tr('Workspace')}
          </Label>
          <Label size={13} ink="muted-foreground">
            {tr('Worktree defaults and local preferences.')}
          </Label>
        </View>
        <Group>
          <PageLink state={state} page="worktrees" first />
          <PageLink state={state} page="hosts" summary={tr('Local')} />
          <PageLink state={state} page="agents" />
          <If when={git()}>
            <PageLink state={state} page="source" />
          </If>
        </Group>
      </View>
      <Group title="Danger Zone">
        <Line
          first
          title="Remove this project from Sunshine"
          description="Files stay on disk, so you can add it again later."
        >
          <Action label={tr('Remove…')} danger testID="project-remove" onPress={remove} />
        </Line>
      </Group>
    </>
  )
}

function Hub(props: ShellProps & { summary: Project; page?: ProjectPage }) {
  const { app, page, summary } = props
  const state = projectState(app, summary)
  const back = () => app.route.project(page ? summary.id : '')
  return (
    <View style={{ gap: 28 }}>
      <View style={{ gap: 5 }}>
        <View class="flex-row items-center" style={{ gap: 9 }}>
          <View style={{ backgroundColor: token('hover'), borderRadius: 16 }}>
            <Tool
              name="ArrowLeft"
              size={16}
              side={30}
              label={tr('Back')}
              onPress={back}
              testID="project-back"
            />
          </View>
          <If when={!page}>
            <Icon name="Folder" ink="muted-foreground" size={20} />
          </If>
          <Label weight={600} size={23} grow lines={3}>
            {page
              ? tr(pages[page].title)
              : (state.current()?.repo.displayName ?? summary.displayName)}
          </Label>
          <Tool
            name="RefreshCw"
            size={15}
            label={tr('Refresh')}
            onPress={() => void state.refresh()}
            testID="project-refresh"
          />
        </View>
        <If when={state.current()}>
          <Label ink="muted-foreground">
            {tr('{{count}} repositories', { count: state.members().length })}
          </Label>
        </If>
      </View>
      <If when={state.error()}>
        <Label ink="destructive" lines={4}>
          {state.error()}
        </Label>
      </If>
      <If
        when={!!state.current()}
        else={
          <Label ink="muted-foreground">
            {state.pending() ? tr('Loading…') : tr('Project not found.')}
          </Label>
        }
      >
        <If when={page} else={<Overview state={state} />}>
          {(item) => <Detail state={state} page={item()} />}
        </If>
      </If>
    </View>
  )
}
export function ProjectSettings(props: ShellProps & { project?: Project; page?: ProjectPage }) {
  const { app } = props
  const entries = app.catalog.settingsProjects
  return (
    <If
      when={props.project}
      else={
        <>
          <Title title="Project Settings" />
          <Group>
            <Each of={entries()} key={(entry) => entry.id}>
              {(entry, index) => (
                <LinkRow
                  first={index() === 0}
                  title=""
                  label={entry().displayName}
                  description={entry().path}
                  id={`choose-project-${entry().displayName}`}
                  icon={entry().kind === 'folder' ? 'Folder' : 'FolderGit2'}
                  summary={entry().hiddenAt ? tr('Hidden') : undefined}
                  onPress={() => app.route.project(entry().id)}
                />
              )}
            </Each>
          </Group>
        </>
      }
    >
      {(summary) => <Hub app={app} summary={summary()} page={props.page} />}
    </If>
  )
}
