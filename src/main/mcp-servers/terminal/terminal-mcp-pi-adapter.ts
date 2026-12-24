import { skip, type TerminalMcpAdapter } from './terminal-mcp-delivery'

export const PI_TERMINAL_MCP_SERVERS_ENV = 'ORCA_PI_MCP_SERVERS'

export const pi: TerminalMcpAdapter = {
  agent: 'pi',
  executables: ['pi'],
  wsl: true,
  async deliver() {
    return skip('Pi is not supported')
  }
}
