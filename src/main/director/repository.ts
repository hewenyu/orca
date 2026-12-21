import { readdir } from 'node:fs/promises'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'

export async function repositoryContext(cwd: string, signal: AbortSignal): Promise<string> {
  const names = await readdir(cwd)
  const entries = names.filter((name) => name !== '.git').slice(0, 100)
  let status: string | undefined
  if (names.includes('.git')) {
    status = await gitExecFileAsync(['status', '--short', '--branch', '--untracked-files=normal'], {
      cwd,
      timeout: 10_000,
      signal,
      maxBuffer: 512 * 1024
    }).then(
      ({ stdout }) => stdout.slice(0, 6000),
      () => undefined
    )
  }
  signal.throwIfAborted()
  return JSON.stringify({ entries, status })
}
