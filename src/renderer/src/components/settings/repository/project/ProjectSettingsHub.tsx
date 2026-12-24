import {
  FolderGit2,
  GitBranch,
  GitFork,
  KeyRound,
  Laptop,
  Plug,
  Settings2,
  ShieldCheck,
  Terminal,
  Workflow
} from 'lucide-react'
import type { Project } from '../../../../../../shared/project/project-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { OrcaHooks } from '../../../../../../shared/workspace-setup/orca-yaml-hook-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { SettingsNavigationRow } from '../../form-controls/SettingsNavigationRow'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../../shared/personal/phase1-surface-policy'

export type ProjectSettingsSubpage =
  | 'general'
  | 'orchestration'
  | 'members'
  | 'secrets'
  | 'hooks'
  | 'worktrees'
  | 'hosts'
  | 'agents'
  | 'mcp'
  | 'source-control'

export function resolveProjectSubPage(
  sectionId: string | null | undefined
): ProjectSettingsSubpage | null {
  if (!sectionId) {
    return null
  }
  if (sectionId === 'project-secrets') {
    return 'secrets'
  }
  if (sectionId.endsWith('-local-commands') || sectionId.includes('hook')) {
    return 'hooks'
  }
  if (sectionId.includes('source-control')) {
    return 'source-control'
  }
  if (sectionId.endsWith('-icon')) {
    return 'general'
  }
  if (sectionId.includes('orchestration')) {
    return 'orchestration'
  }
  if (sectionId.includes('mcp')) {
    return PERSONAL_PHASE1_SURFACES.mcpManagement ? 'mcp' : null
  }
  return null
}

export function getProjectSubPageTitle(subpage: ProjectSettingsSubpage, t: Translate): string {
  switch (subpage) {
    case 'general':
      return t('settings.project.hub.general', 'General')
    case 'orchestration':
      return t(
        'settings.project.hub.orchestration',
        'Team Orchestration (Leader & Frontline Workers)'
      )
    case 'members':
      return t('settings.project.hub.members', 'Repositories & folders')
    case 'secrets':
      return t('settings.project.hub.secrets', 'Secrets & environment')
    case 'hooks':
      return t('settings.project.hub.hooks', 'Hooks & cleanup')
    case 'worktrees':
      return t('settings.project.hub.worktrees', 'Worktrees & files')
    case 'hosts':
      return t('settings.project.hub.hosts', 'Hosts & runtime')
    case 'agents':
      return PERSONAL_PHASE1_SURFACES.embeddedBrowser
        ? t('settings.project.hub.agents', 'Agent trust & browser')
        : t('settings.project.hub.agentTrust', 'Agent trust')
    case 'mcp':
      return t('settings.project.hub.mcp', 'MCP servers')
    case 'source-control':
      return t('settings.project.hub.sourceControl', 'Source Control & GitHub')
  }
}

type ProjectSettingsHubProps = {
  repo: Repo
  project: Project | null
  yamlHooks: OrcaHooks | null
  hooksSupported: boolean
  isLocalWindowsProject: boolean
  onOpenSubpage: (page: ProjectSettingsSubpage) => void
  removeSection: React.ReactNode
}

export function ProjectSettingsHub({
  repo,
  project,
  yamlHooks,
  hooksSupported,
  isLocalWindowsProject,
  onOpenSubpage,
  removeSection
}: ProjectSettingsHubProps): React.JSX.Element {
  const t = useTranslate()
  const isFolder = isFolderRepo(repo)
  const memberCount = project?.members && project.members.length > 0 ? project.members.length : 1
  const envCount = Object.keys(project?.config?.envVars ?? {}).length
  const secretCount = new Set([
    ...(yamlHooks?.secrets ?? []).map((s) => s.name),
    ...(project?.config?.secretDeclarations ?? []).map((s) => s.name)
  ]).size

  const membersValue = t('settings.project.hub.memberCount', '{{count}} members', {
    count: memberCount,
    defaultValue_one: '{{count}} member'
  })
  const envSecretParts: string[] = []
  if (envCount > 0) {
    envSecretParts.push(t('settings.project.hub.envCount', '{{count}} env', { count: envCount }))
  }
  if (secretCount > 0) {
    envSecretParts.push(
      t('settings.project.hub.secretCount', '{{count}} secrets', {
        count: secretCount,
        defaultValue_one: '{{count}} secret'
      })
    )
  }
  const secretsValue =
    envSecretParts.length > 0 ? envSecretParts.join(' · ') : t('settings.project.hub.none', 'None')

  const hasContextRows =
    Boolean(project) || PERSONAL_PHASE1_SURFACES.mcpManagement || hooksSupported

  return (
    <div className="space-y-7">
      <SettingsGroup>
        <SettingsNavigationRow
          icon={<Settings2 className="size-4" />}
          title={t('settings.project.hub.general', 'General')}
          description={
            PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
              ? t(
                  'settings.project.hub.generalDesc',
                  'Display name, icon, Jira project, and sidebar visibility'
                )
              : t(
                  'settings.project.hub.generalDescLocal',
                  'Display name, icon, and sidebar visibility'
                )
          }
          onClick={() => onOpenSubpage('general')}
        />
        <SettingsNavigationRow
          icon={<Workflow className="size-4" />}
          title={getProjectSubPageTitle('orchestration', t)}
          description={t(
            'settings.project.hub.orchestrationDesc',
            'Customize the Leader and frontline workers for this project, or inherit the global default team'
          )}
          onClick={() => onOpenSubpage('orchestration')}
        />
      </SettingsGroup>

      {hasContextRows ? (
        <SettingsGroup
          title={t('settings.project.hub.contextGroup', 'Project context')}
          description={
            PERSONAL_PHASE1_SURFACES.mcpManagement
              ? t(
                  'settings.project.hub.contextGroupDesc',
                  'Code, secrets, MCP servers, and setup hooks provided to workspaces, bots, and sandboxes.'
                )
              : PERSONAL_PHASE1_SURFACES.bots
                ? t(
                    'settings.project.hub.contextGroupDescNoMcp',
                    'Code, secrets, and setup hooks provided to workspaces, bots, and sandboxes.'
                  )
                : t(
                    'settings.project.hub.contextGroupDescLocal',
                    'Code, secrets, and setup hooks provided to workspaces and sandboxes.'
                  )
          }
        >
          {project ? (
            <SettingsNavigationRow
              icon={<FolderGit2 className="size-4" />}
              title={t('settings.project.hub.members', 'Repositories & folders')}
              description={t(
                'settings.project.hub.membersDesc',
                'Git repositories and non-git folders included in this project'
              )}
              value={membersValue}
              onClick={() => onOpenSubpage('members')}
            />
          ) : null}
          {project ? (
            <SettingsNavigationRow
              icon={<KeyRound className="size-4" />}
              title={t('settings.project.hub.secrets', 'Secrets & environment')}
              description={t(
                'settings.project.hub.secretsDesc',
                'Declared secret names and host-local vault bindings'
              )}
              value={secretsValue}
              onClick={() => onOpenSubpage('secrets')}
            />
          ) : null}
          {PERSONAL_PHASE1_SURFACES.mcpManagement ? (
            <SettingsNavigationRow
              icon={<Plug className="size-4" />}
              title={t('settings.project.hub.mcp', 'MCP servers')}
              description={t(
                'settings.project.hub.mcpDesc',
                'Inherits global MCP servers; toggle overrides for this project'
              )}
              onClick={() => onOpenSubpage('mcp')}
            />
          ) : null}
          {hooksSupported ? (
            <SettingsNavigationRow
              icon={<Terminal className="size-4" />}
              title={t('settings.project.hub.hooks', 'Hooks & cleanup')}
              description={t(
                'settings.project.hub.hooksDesc',
                'Setup and archive scripts, orca.yaml, and workspace cleanup'
              )}
              onClick={() => onOpenSubpage('hooks')}
            />
          ) : null}
        </SettingsGroup>
      ) : null}

      <SettingsGroup
        title={
          PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
            ? t('settings.project.hub.workspaceHostsGroup', 'Workspace & hosts')
            : t('settings.project.hub.workspaceGroup', 'Workspace')
        }
        description={
          PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
            ? t(
                'settings.project.hub.workspaceHostsGroupDesc',
                'Host-specific checkouts, worktree defaults, and local preferences.'
              )
            : t(
                'settings.project.hub.workspaceGroupDesc',
                'Worktree defaults and local preferences.'
              )
        }
      >
        <SettingsNavigationRow
          icon={<GitFork className="size-4" />}
          title={t('settings.project.hub.worktrees', 'Worktrees & files')}
          description={t(
            'settings.project.hub.worktreesDesc',
            'Shared paths, sparse checkout presets, and formatter'
          )}
          onClick={() => onOpenSubpage('worktrees')}
        />
        {isLocalWindowsProject ? (
          <SettingsNavigationRow
            icon={<Laptop className="size-4" />}
            title={t('settings.project.hub.hosts', 'Hosts & runtime')}
            description={t(
              'settings.project.hub.hostsDesc',
              'Host setups and local runtime preferences'
            )}
            onClick={() => onOpenSubpage('hosts')}
          />
        ) : null}
        <SettingsNavigationRow
          icon={<ShieldCheck className="size-4" />}
          title={getProjectSubPageTitle('agents', t)}
          description={
            PERSONAL_PHASE1_SURFACES.embeddedBrowser
              ? t(
                  'settings.project.hub.agentsDesc',
                  'Folder trust policy and shared browser profile'
                )
              : t('settings.project.hub.agentTrustDesc', 'Folder trust policy')
          }
          onClick={() => onOpenSubpage('agents')}
        />
        {!isFolder ? (
          <SettingsNavigationRow
            icon={<GitBranch className="size-4" />}
            title={t('settings.project.hub.sourceControl', 'Source Control & GitHub')}
            description={t(
              'settings.project.hub.sourceControlDesc',
              'Fork sync, GitHub account, and AI commit settings'
            )}
            onClick={() => onOpenSubpage('source-control')}
          />
        ) : null}
      </SettingsGroup>

      {removeSection}
    </div>
  )
}
