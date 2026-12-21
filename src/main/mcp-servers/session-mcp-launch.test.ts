import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sessionMcpLaunchTools } from './session-mcp-launch'
import { SessionMcpTools } from './session-mcp-tools'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-personal-mcp-launch-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('sessionMcpLaunchTools under Orca Personal (mcpManagement disabled)', () => {
  it('returns SessionMcpTools.none and never grants relay tokens for non-bot or bot sessions', async () => {
    const hostFolder = makeTempDir()
    const botFolder = makeTempDir()
    mkdirSync(join(hostFolder, 'mcp-servers'), { recursive: true })
    writeFileSync(
      join(hostFolder, 'mcp-servers', 'servers.json'),
      JSON.stringify({
        version: 1,
        servers: [
          {
            name: 'linear',
            transport: { type: 'http', url: 'https://mcp.linear.app/mcp' },
            enabled: true
          }
        ]
      }),
      'utf8'
    )
    writeFileSync(
      join(botFolder, 'tools.json'),
      JSON.stringify({
        version: 1,
        servers: [
          {
            name: 'bot-own-server',
            transport: { type: 'http', url: 'https://example.com/mcp' }
          }
        ]
      }),
      'utf8'
    )

    const grant = vi.fn()
    const record = {
      sessionId: 'sess_1',
      provider: 'claude',
      location: { workspaceId: 'repo_1::ws_1' }
    } as const

    const regular = await sessionMcpLaunchTools(null, record, botFolder, {
      relay: { grant },
      hostFolder
    })
    expect(regular.tools).toBe(SessionMcpTools.none)
    expect(regular.launched).toBeNull()

    const bot = await sessionMcpLaunchTools(
      { id: 'bot_1', hostMcpServers: true },
      record,
      botFolder,
      {
        relay: { grant },
        hostFolder
      }
    )
    expect(bot.tools).toBe(SessionMcpTools.none)
    expect(bot.launched).toBeNull()
    expect(grant).not.toHaveBeenCalled()
  })
})
