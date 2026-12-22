import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import {
  authorityProfile,
  openAuthorityRuntime
} from '../../agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { RpcDispatcher } from '../dispatcher'
import { LOCAL_DESKTOP_RPC_CONFIG } from './local-desktop-rpc'

it('reads a local folder diff through the desktop dispatcher without an account or paired host', async () => {
  const folderPath = await mkdtemp(join(tmpdir(), 'yueban-local-folder-'))
  const git = (...args: string[]) => promisify(execFile)('git', ['-C', folderPath, ...args])
  try {
    await writeFile(join(folderPath, 'readme.md'), 'before\n')
    await git('init', '-q')
    await git('add', '-A')
    await git(
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'init'
    )
    await writeFile(join(folderPath, 'readme.md'), 'after-local-folder\n')

    const { profile, groupId, runtime } = await openAuthorityRuntime(await authorityProfile([]))
    const folder = profile.createFolderWorkspace({
      projectGroupId: groupId,
      folderPath,
      name: 'Local Folder',
      connectionId: null
    })
    const dispatcher = new RpcDispatcher({ runtime, ...LOCAL_DESKTOP_RPC_CONFIG })
    const diff = await dispatcher.dispatch({
      id: 'local-diff',
      authToken: '',
      method: 'git.diff',
      params: {
        worktree: `id:${folderWorkspaceKey(folder.id)}`,
        filePath: 'readme.md',
        staged: false
      }
    })
    expect(diff, JSON.stringify(diff)).toMatchObject({ ok: true })
    expect(diff.ok && JSON.stringify(diff.result)).toContain('after-local-folder')
  } finally {
    await rm(folderPath, { recursive: true, force: true })
  }
})
