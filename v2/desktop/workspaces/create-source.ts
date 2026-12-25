import { tr } from '../i18n/language'
import { folderWorkspaceKey } from '../../../src/shared/workspace/identity/workspace-scope'
import type { Project } from '../shell/catalog'
import { parseGitHubIssueOrPRLink } from '../../../src/shared/github/repositories/links'
import { parseGitLabIssueOrMRLink } from '../../../src/shared/new-workspace/gitlab-links'
import { MARINE_CREATURES } from '../../../src/shared/worktree/naming/marine-creatures'
import type { Glyph } from '../ui/controls'
import { record } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'

export type Source = 'smart' | 'issue' | 'branch' | 'name'
export const sources: { mode: Source; title: string; icon: Glyph; placeholder: string }[] = [
  {
    mode: 'smart',
    title: 'Automatic',
    icon: 'Sparkles',
    placeholder: 'Type a name, #1234, branch, GitHub, or GitLab URL'
  },
  {
    mode: 'issue',
    title: 'Issue or pull request',
    icon: 'GitPullRequest',
    placeholder: 'Enter #1234, a GitHub or GitLab URL'
  },
  {
    mode: 'branch',
    title: 'Open existing branch',
    icon: 'GitBranch',
    placeholder: 'Existing branch name'
  },
  { mode: 'name', title: 'Use name', icon: 'Pencil', placeholder: 'Worktree name' }
]

export async function references(app: Desktop, id: string, query: string, signal?: AbortSignal) {
  const result = await app.client.call(
    'repo.searchRefs',
    { repo: `id:${id}`, query },
    15000,
    signal
  )
  return record(result) && Array.isArray(result.refs)
    ? result.refs.filter((ref): ref is string => typeof ref === 'string' && ref.startsWith('refs/'))
    : []
}
export const shortRef = (ref: string) => ref.replace(/^refs\/(?:heads|remotes)\//, '')
export function randomName() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]
  return MARINE_CREATURES[n % MARINE_CREATURES.length].toLowerCase()
}
function link(input: string) {
  const gitlab = parseGitLabIssueOrMRLink(input)
  const parsed = gitlab ?? parseGitHubIssueOrPRLink(input)
  if (!parsed) {
    throw new Error(tr('Enter a GitHub issue, pull request or GitLab work item URL.'))
  }
  const { number, type } = parsed
  const provider = gitlab ? 'gitlab' : 'github'
  const url = new URL(input)
  if (url.username || url.password || !Number.isSafeInteger(number)) {
    throw new Error(tr('Enter a work item URL without credentials.'))
  }
  const key = gitlab
    ? type === 'issue'
      ? 'linkedGitLabIssue'
      : 'linkedGitLabMR'
    : type === 'issue'
      ? 'linkedIssue'
      : 'linkedPR'
  return {
    name: `${type}-${number}`,
    [key]: number,
    linkedWorkItem: {
      provider,
      type,
      number,
      title: `${type.toUpperCase()} #${number}`,
      url: url.origin + url.pathname
    }
  }
}
export function createArgs(
  source: Source,
  input: string,
  base: string,
  refs: string[],
  fallback: string
) {
  const value = input.trim()
  const baseBranch = base.trim() || undefined
  if (source === 'branch') {
    const ref = refs.find((r) => r === value || shortRef(r) === value)
    if (!ref) {
      throw new Error(tr('Select an existing branch.'))
    }
    const name = ref.startsWith('refs/remotes/')
      ? shortRef(ref).split('/').slice(1).join('/')
      : shortRef(ref)
    return {
      name: name.replaceAll('/', '-'),
      baseBranch: ref,
      branchNameOverride: name,
      branchIntent: 'open-existing-v2'
    }
  }
  if (!value) {
    if (source === 'issue') {
      throw new Error(tr('Enter an issue number or URL.'))
    }
    return { name: fallback, nameWasGenerated: true, baseBranch }
  }
  if (source !== 'name') {
    if (/^https?:\/\//i.test(value)) {
      return { ...link(value), baseBranch }
    }
    if (/^#\d+$/.test(value) || (source === 'issue' && /^\d+$/.test(value))) {
      const number = Number(value.replace(/^#/, ''))
      if (!Number.isSafeInteger(number) || number < 1) {
        throw new Error(tr('Enter a positive issue number.'))
      }
      return { name: `issue-${number}`, linkedIssue: number, baseBranch }
    }
    if (source === 'issue') {
      throw new Error(tr('Enter an issue number or URL.'))
    }
  }
  return { name: value, baseBranch }
}

export async function createWorkspace(
  app: Desktop,
  project: Project,
  text: string,
  request: Record<string, unknown>,
  mutationId: string
) {
  const result = project.groupId
    ? await app.client.call(
        'folderWorkspace.create',
        {
          projectGroupId: project.groupId,
          name: text,
          runHooks: request.runHooks,
          startupAgent: request.startupAgent,
          createdWithAgent: request.createdWithAgent
        },
        180000
      )
    : await app.client.call('worktree.create', { ...request, clientMutationId: mutationId }, 180000)
  const created = record(result)
    ? project.groupId
      ? result.folderWorkspace
      : result.worktree
    : null
  if (!record(result) || !record(created) || typeof created.id !== 'string') {
    throw new Error(tr('Workspace creation was not confirmed.'))
  }
  const id = project.groupId ? folderWorkspaceKey(created.id) : created.id
  app.prefs.collapsed.update((ids) => ids.filter((key) => key !== project.id))
  await app.catalog.refresh((w) => w.id === id)
  app.floating.set(false)
  app.show('workspaces')
  if (result.setupTrustMismatch) {
    app.toast(tr('Setup skipped because the commands changed.'))
  }
  if (typeof result.warning === 'string' && result.warning) {
    app.toast(result.warning)
  }
  if (Array.isArray(result.warnings)) {
    for (const warning of result.warnings) {
      if (typeof warning === 'string') {
        app.toast(warning)
      } else if (record(warning) && typeof warning.message === 'string') {
        app.toast(warning.message)
      }
    }
  }
}
