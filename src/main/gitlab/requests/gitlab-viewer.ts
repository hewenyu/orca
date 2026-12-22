import type { GitLabViewer } from '../../../shared/gitlab/gitlab-types'
import { acquire, release } from './glab-request-admission'
import { glabExecFileAsync } from '../../git/command-runner/hosted-cli/glab-exec-file'

export async function getAuthenticatedViewer(): Promise<GitLabViewer | null> {
  await acquire()
  try {
    const { stdout } = await glabExecFileAsync(['api', 'user'])
    const viewer = JSON.parse(stdout) as { username?: string; email?: string | null }
    if (!viewer.username?.trim()) {
      return null
    }
    return {
      username: viewer.username.trim(),
      email: viewer.email?.trim() || null
    }
  } catch {
    return null
  } finally {
    release()
  }
}

// Uncached: a cached viewer goes stale when glab switches accounts on this host, a WSL distro or a paired server.
export async function readGlabViewer(
  hostArgs: string[],
  options: Parameters<typeof glabExecFileAsync>[1]
): Promise<Record<string, unknown>> {
  const { stdout } = await glabExecFileAsync(['api', ...hostArgs, 'user'], options)
  const viewer: unknown = JSON.parse(stdout)
  return viewer !== null && typeof viewer === 'object' ? { ...viewer } : {}
}
