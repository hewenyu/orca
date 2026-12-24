import type { BotToolServer } from '../../../../shared/bot-tools'
import type { SessionMcpTools } from '../../../mcp-servers/session-mcp-tools'

export const PI_BOT_TOOLS_ENV = 'ORCA_PI_BOT_TOOLS'
export const PI_BOT_TOOLS_EXTENSION_FILE = 'orca-bot-tools.ts'

export function piMcpServersExtensionSource(envName: string): string {
  return [
    `const KEPT = Symbol.for('orca.${envName}')`,
    'export default function (pi) {',
    `  globalThis[KEPT] ??= process.env.${envName}`,
    `  delete process.env.${envName}`,
    '  const raw = globalThis[KEPT]',
    "  if (!raw || typeof pi.registerMcpServer !== 'function') return",
    '  for (const [name, config] of Object.entries(JSON.parse(raw))) {',
    '    try {',
    '      pi.registerMcpServer(name, config)',
    '    } catch (error) {',
    '      console.error(`Orca could not add the tool ${name}:`, error)',
    '    }',
    '  }',
    '}',
    ''
  ].join('\n')
}

export const PI_BOT_TOOLS_EXTENSION_SOURCE = piMcpServersExtensionSource(PI_BOT_TOOLS_ENV)

export function piMcpServersConfig(servers: readonly BotToolServer[]): string {
  return JSON.stringify(
    Object.fromEntries(
      servers.map((server) => [
        server.name,
        'url' in server
          ? { url: server.url, ...(server.headers ? { headers: server.headers } : {}) }
          : {
              command: server.command,
              args: server.args,
              ...(server.env ? { env: server.env } : {})
            }
      ])
    )
  )
}

export function piBotToolsConfig(tools: SessionMcpTools): string | null {
  return tools.servers.length === 0 ? null : piMcpServersConfig(tools.servers)
}
