import type { ProjectPage } from '../routes'
import type { Glyph } from '../../ui/controls'
export const pages = {
  general: {
    title: 'General',
    description: 'Display name, icon, and sidebar visibility',
    icon: 'SlidersHorizontal'
  },
  orchestration: {
    title: 'Team Orchestration (Leader & Frontline Workers)',
    description:
      'Customize the Leader and frontline workers for this project, or inherit the global default team',
    icon: 'Layers'
  },
  members: {
    title: 'Repositories & folders',
    description: 'Git repositories and non-git folders included in this project',
    icon: 'FolderGit2'
  },
  secrets: {
    title: 'Secrets & environment',
    description: 'Declared secret names and host-local vault bindings',
    icon: 'Key'
  },
  hooks: {
    title: 'Hooks & cleanup',
    description: 'Setup and archive scripts, orca.yaml, and workspace cleanup',
    icon: 'Terminal'
  },
  worktrees: {
    title: 'Worktrees & files',
    description: 'Shared paths, sparse checkout presets, and formatter',
    icon: 'GitFork'
  },
  hosts: {
    title: 'Hosts & runtime',
    description: 'Local checkout and runtime settings',
    icon: 'Server'
  },
  agents: { title: 'Agent trust', description: 'Folder trust policy', icon: 'ShieldCheck' },
  source: {
    title: 'Source Control & GitHub',
    description: 'Fork sync, GitHub account, and AI commit settings',
    icon: 'GitBranch'
  }
} as const satisfies Record<ProjectPage, { title: string; description: string; icon: Glyph }>
export const projectPages = Object.values(pages)
