import { realpath } from 'node:fs/promises'
import {
  isRepoOnCatalogHost,
  LOCAL_EXECUTION_HOST_ID
} from '../../shared/execution-host/execution-host'
import { isWslUncPath } from '../../shared/file-access/wsl-paths'
import { splitWorktreeIdForFilesystem } from '../../shared/worktree/id'
import { directorCommandSchema } from '../../shared/director/contract'
import { listWorktreesSharedStrict } from '../git/worktrees/catalog/worktree-scan-cache'
import {
  areWorktreePathsEqual,
  canonicalWorktreePath
} from '../git/worktrees/catalog/worktree-path-comparison'
import type { Store } from '../persistence/loading-store/store'
import { sendToAllFullWindows } from '../window/app-window-routing'
import { mainI18n } from '../i18n/main-i18n'
import { DirectorFiles } from './files'
import { localTurnRunner } from './launch'
import { repositoryContext } from './repository'
import { DirectorWorkspace } from './workspace'

async function localCheckout(store: Store, worktreeId: string): Promise<string> {
  const parsed = splitWorktreeIdForFilesystem(worktreeId)
  const repo = parsed && store.getRepoForHost(parsed.repoId, LOCAL_EXECUTION_HOST_ID)
  if (!parsed || !repo || !isRepoOnCatalogHost(repo) || isWslUncPath(repo.path)) {
    throw new Error('Choose a local workspace for orchestration.')
  }
  if (areWorktreePathsEqual(repo.path, parsed.worktreePath)) {
    return realpath(repo.path)
  }
  if (repo.kind !== 'folder') {
    const rows = await listWorktreesSharedStrict(repo.path)
    const row = rows.find(
      (entry) => !entry.isBare && areWorktreePathsEqual(entry.path, parsed.worktreePath)
    )
    if (row) {
      return realpath(row.path)
    }
  }
  throw new Error('This workspace is no longer registered with the project.')
}

type WorkspaceEntry = { workspace: Promise<DirectorWorkspace>; ids: Set<string> }
const workspaces = new Map<string, WorkspaceEntry>()

export async function handleDirectorRequest(
  store: Store,
  profile: string,
  worktreeId: string,
  payload: unknown
) {
  const command = directorCommandSchema.parse(payload)
  const cwd = await localCheckout(store, worktreeId)
  const key = canonicalWorktreePath(cwd)
  let entry = workspaces.get(key)
  if (!entry) {
    const ids = new Set<string>()
    const workspace = DirectorWorkspace.open({
      files: new DirectorFiles(cwd, profile, mainI18n.language.startsWith('zh')),
      context: repositoryContext,
      invoke: localTurnRunner(cwd, () => store.getSettings()),
      publish(view) {
        for (const id of ids) {
          sendToAllFullWindows('director:changed', id, view)
        }
      }
    })
    entry = { workspace, ids }
    workspaces.set(key, entry)
    void workspace.catch(() => workspaces.delete(key))
  }
  entry.ids.add(worktreeId)
  return (await entry.workspace).request(command)
}

export function shutDownDirectors(): void {
  for (const entry of workspaces.values()) {
    void entry.workspace.then(
      (workspace) => workspace.shutdown(),
      () => undefined
    )
  }
  workspaces.clear()
}
