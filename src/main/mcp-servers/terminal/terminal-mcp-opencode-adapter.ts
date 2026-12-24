import { skip, type TerminalMcpAdapter } from './terminal-mcp-delivery'

export const opencode: TerminalMcpAdapter = {
  agent: 'opencode',
  executables: ['opencode', 'opencode2'],
  wsl: true,
  async deliver() {
    return skip('OpenCode is not supported')
  }
}
