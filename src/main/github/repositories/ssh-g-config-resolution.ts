import { runProcess } from '@orca/process-host'
import { access } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'

export type SshResolvedConfig = {
  hostname: string
  user?: string
  port: number
}

const SSH_G_TIMEOUT_MS = 5000

function passwdHomeSshConfigPath(): string {
  try {
    return join(userInfo().homedir, '.ssh', 'config')
  } catch {
    return join(homedir(), '.ssh', 'config')
  }
}

async function sshGArgsForHost(host: string): Promise<string[]> {
  const homeConfigPath = join(homedir(), '.ssh', 'config')
  if (
    homeConfigPath !== passwdHomeSshConfigPath() &&
    (await access(homeConfigPath).then(
      () => true,
      () => false
    ))
  ) {
    return ['-F', homeConfigPath, '-G', '--', host]
  }
  return ['-G', '--', host]
}

export function parseSshGOutput(stdout: string): SshResolvedConfig {
  const map = new Map<string, string>()
  for (const line of stdout.split('\n')) {
    const spaceIdx = line.indexOf(' ')
    if (spaceIdx === -1) {
      continue
    }
    const key = line.substring(0, spaceIdx).toLowerCase()
    const value = line.substring(spaceIdx + 1).trim()
    map.set(key, value)
  }
  return {
    hostname: map.get('hostname') ?? '',
    user: map.get('user') || undefined,
    port: Number.parseInt(map.get('port') ?? '22', 10)
  }
}

export async function resolveWithSshG(host: string): Promise<SshResolvedConfig | null> {
  try {
    const result = await runProcess({
      program: process.env.ORCA_SYSTEM_SSH_PATH || 'ssh',
      args: await sshGArgsForHost(host),
      stdio: 'pipe',
      timeoutMs: SSH_G_TIMEOUT_MS
    })
    if (result.code !== 0 || result.timedOut) {
      return null
    }
    return parseSshGOutput(result.stdout)
  } catch {
    return null
  }
}
