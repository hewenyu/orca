import type { IncomingMessage, ServerResponse } from 'node:http'

export type RelayProcesses = Pick<SharedMcpProcesses, 'handle' | 'close'>

export type SharedMcpProcessRequest = {
  folder: string
  serverId: string
  req: IncomingMessage
  res: ServerResponse
  body: Buffer | undefined
  signal?: AbortSignal
  normalizeForAntigravity?: boolean
}

export async function prepareMcpCommandLaunch(
  server: { command: string; args: string[]; env?: Record<string, string> },
  cwd: string
): Promise<{
  program: string
  args: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv | undefined
}> {
  return {
    program: server.command,
    args: server.args,
    cwd,
    env: server.env ? { ...process.env, ...server.env } : { ...process.env }
  }
}

export class SharedMcpProcesses {
  async handle(_request: SharedMcpProcessRequest): Promise<void> {}
  async reconcile(_folder: string): Promise<void> {}
  close(): void {}
}

export const sharedMcpProcesses = new SharedMcpProcesses()
