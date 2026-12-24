import { getRepoSshConnectionId } from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import { isWslMoveRepoBlocked } from '../../wsl/macos-wsl-move-stubs'

export function canProbeRepositoryMetadata(repo: Repo): boolean {
  return repo.kind !== 'folder' && !getRepoSshConnectionId(repo) && !isWslMoveRepoBlocked(repo)
}
